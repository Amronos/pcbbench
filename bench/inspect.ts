import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Effect, FileSystem, Schema } from 'effect';
import { Argument, Command } from 'effect/cli';
import { ChildProcess } from 'effect/process';
import { basename } from 'node:path';
import { readRun, RENDER_SIZE, RENDERS, updateMetrics } from './board.ts';
import { exec, run } from './command.ts';
import { bySeverity, DrcReport, floorRules, Project, summarizeDrc, Violation } from './drc.ts';
import { matchFab } from './fab-match.ts';
import { RunBoard, runIdArgument } from './runs.ts';

const Drc = Schema.fromJsonString(
	Schema.Struct({ ...DrcReport.fields, schematic_parity: Schema.Array(Schema.Unknown) })
);

const Erc = Schema.fromJsonString(
	Schema.Struct({ sheets: Schema.Array(Schema.Struct({ violations: Schema.Array(Violation) })) })
);

const LAYER_IMAGES = ['F.Silkscreen', 'B.Silkscreen', 'F.Mask', 'B.Mask', 'F.Fab', 'B.Fab'];

class KicadVersionError extends Schema.TaggedError<KicadVersionError>()('KicadVersionError', {
	message: Schema.String
}) {}

const inspect = Effect.fn('inspect')(function* ({
	runId,
	kicadCli
}: {
	readonly runId: string;
	readonly kicadCli: string;
}) {
	const fs = yield* FileSystem.FileSystem;
	const { runDir, info, board, footprints, parts, copperLayers } = yield* readRun(runId, RunBoard);

	// kicad-cli writes a local-settings .kicad_prl next to the board when there is none.
	const localSettings = board.replace(/\.kicad_pcb$/, '.kicad_prl');
	const hadLocalSettings = yield* fs.exists(localSettings);

	const cliVersion = (yield* run(ChildProcess.make`${kicadCli} version --format about`)).match(
		/^Version: ([^,]+)/m
	)?.[1];

	const runVersion = info.versions.kicad.split(' ')[0];

	// Backplane's fork calls itself 10.99.0-unknown-bp.4.
	if (cliVersion?.replace('-unknown-', '-') !== runVersion)
		return yield* new KicadVersionError({
			message: `${kicadCli} is KiCad ${cliVersion}, but the run used ${runVersion}`
		});

	if (!hadLocalSettings)
		yield* Effect.addFinalizer(() => fs.remove(localSettings, { force: true }).pipe(Effect.ignore));

	const work = yield* fs.makeTempDirectoryScoped({ prefix: 'pcbbench-inspect-' });

	// DRC runs on a copy with PCBWay's minimums.
	yield* fs.copy(`${runDir}/output`, `${work}/output`);
	const checkedBoard = `${work}/output/${info.board}`;
	const projectPath = checkedBoard.replace(/\.kicad_pcb$/, '.kicad_pro');
	const project = yield* Schema.decodeEffect(Project)(yield* fs.readFileString(projectPath));
	const floored = floorRules(project);

	yield* fs.writeFileString(projectPath, JSON.stringify(floored, null, 2));

	// Saved zone fills can be stale; refilling checks the design as KiCad would plot it.
	yield* run(
		ChildProcess.make`${kicadCli} pcb drc --format json --units mm --severity-error --severity-warning --schematic-parity --refill-zones -o ${work}/drc.json ${checkedBoard}`
	);
	const drc = yield* Schema.decodeEffect(Drc)(yield* fs.readFileString(`${work}/drc.json`));
	yield* run(
		ChildProcess.make`${kicadCli} sch erc --format json --severity-error --severity-warning -o ${work}/erc.json ${board.replace(/\.kicad_pcb$/, '.kicad_sch')}`
	);
	const erc = yield* Schema.decodeEffect(Erc)(yield* fs.readFileString(`${work}/erc.json`));

	const smdSides = new Set(parts.filter((part) => part.smd).map((part) => part.side));

	const expectedLayers = [
		...copperLayers,
		'Edge.Cuts',
		'F.Mask',
		'B.Mask',
		'F.Silkscreen',
		...(smdSides.has('top') ? ['F.Paste'] : []),
		...(smdSides.has('bottom') ? ['B.Paste'] : []),
		'PTH',
		...(footprints.some((footprint) => footprint.pads.some((pad) => pad.type === 'np_thru_hole'))
			? ['NPTH']
			: [])
	];

	const fab = info.fabZip
		? yield* matchFab(kicadCli, board, `${runDir}/output/${info.fabZip}`, expectedLayers, work)
		: undefined;

	// KiCad reports each model it can't load while exporting a mesh, using its own path resolution.
	const glb = yield* exec(
		ChildProcess.make`${kicadCli} pcb export glb --no-dnp -f -o ${work}/board.glb ${board}`
	);

	const unloaded = new Set(
		[...`${glb.stdout}${glb.stderr}`.matchAll(/Could not add 3D model for (\S+?)\.?$/gm)].map(
			([, ref]) => ref
		)
	);

	const missing3dModels = parts
		.filter((part) => !part.hasModel || unloaded.has(part.ref))
		.map((part) => part.ref);

	for (const [name, args] of Object.entries(RENDERS)) {
		yield* run(
			ChildProcess.make`${kicadCli} pcb render ${RENDER_SIZE} ${args} -o ${runDir}/renders/${name}.png ${board}`
		);
	}

	yield* run(
		ChildProcess.make`${kicadCli} pcb export svg --mode-multi --check-zones --exclude-drawing-sheet --page-size-mode 2 --layers ${[...copperLayers, ...LAYER_IMAGES].join(',')} --common-layers Edge.Cuts -o ${work}/layers ${board}`
	);

	const layers = `${runDir}/renders/layers`;
	const prefix = `${basename(board, '.kicad_pcb')}-`;

	// KiCad names plots after the designer's layer names, such as GND for In1.Cu.
	const renamedLayers = new Map(
		[
			...(yield* fs.readFileString(board)).matchAll(
				/^\s*\(\d+ "([FB]|In\d+)\.Cu" \w+ "([^"]+)"\)/gm
			)
		].map(([, side, name = '']) => [name.replaceAll('.', '_'), `${side}_Cu`])
	);

	yield* fs.remove(layers, { recursive: true, force: true });
	yield* fs.makeDirectory(layers, { recursive: true });

	for (const svg of yield* fs.readDirectory(`${work}/layers`)) {
		const plotted = svg.slice(prefix.length).replace(/\.svg$/, '');
		const png = `${renamedLayers.get(plotted) ?? plotted}.png`;
		yield* run(
			ChildProcess.make`rsvg-convert -w 2400 -b white -o ${layers}/${png} ${work}/layers/${svg}`
		);
	}

	yield* updateMetrics(runId, {
		drc: { ...summarizeDrc(drc), schematicParityIssues: drc.schematic_parity.length },
		erc: bySeverity(erc.sheets.flatMap((sheet) => sheet.violations)),
		fab,
		missing3dModels: { count: missing3dModels.length, refs: missing3dModels }
	});
}, Effect.scoped);

Command.make(
	'inspect',
	{
		runId: runIdArgument,
		kicadCli: Argument.String('kicad-cli').pipe(
			Argument.withDescription('kicad-cli of the KiCad version the run used')
		)
	},
	inspect
).pipe(Command.run({ version: '0.0.0' }), Effect.provide(BunServices.layer), BunRuntime.runMain);
