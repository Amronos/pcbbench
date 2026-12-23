import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Effect, FileSystem, Schema } from 'effect';
import { Argument, Command } from 'effect/cli';
import { ChildProcess } from 'effect/process';
import { basename } from 'node:path';
import { readRun, RENDER_SIZE, RENDERS, updateMetrics } from './board.ts';
import { exec, run } from './command.ts';
import { shortedNets } from './drc.ts';
import { matchFab } from './fab-match.ts';
import { runIdArgument } from './runs.ts';

const Violation = Schema.Struct({ severity: Schema.String, type: Schema.String });

type Violation = typeof Violation.Type;

const DrcViolation = Schema.Struct({
	...Violation.fields,
	description: Schema.String,
	items: Schema.Array(Schema.Struct({ description: Schema.String, uuid: Schema.String }))
});

const Drc = Schema.fromJsonString(
	Schema.Struct({
		violations: Schema.Array(DrcViolation),
		unconnected_items: Schema.Array(Schema.Unknown),
		schematic_parity: Schema.Array(Schema.Unknown)
	})
);

const Erc = Schema.fromJsonString(
	Schema.Struct({ sheets: Schema.Array(Schema.Struct({ violations: Schema.Array(Violation) })) })
);

const withRest = <S extends Schema.Struct.Fields>(fields: S) =>
	Schema.StructWithRest(Schema.Struct(fields), [Schema.Record(Schema.String, Schema.Unknown)]);

const Project = Schema.fromJsonString(
	withRest({
		board: withRest({
			design_settings: withRest({
				rules: Schema.Record(Schema.String, Schema.Unknown),
				rule_severities: Schema.Record(Schema.String, Schema.String)
			})
		})
	})
);

// PCBWay's standard capabilities: rule, its DRC check, and the fab's minimum in mm.
const PCBWAY_MINIMUMS = [
	['min_track_width', 'track_width', 0.1],
	['min_clearance', 'clearance', 0.1],
	['min_through_hole_diameter', 'drill_out_of_range', 0.15],
	['min_via_annular_width', 'annular_width', 0.15],
	['min_copper_edge_clearance', 'copper_edge_clearance', 0.25],
	['min_hole_to_hole', 'hole_to_hole', 0.28]
] as const;

const LAYER_IMAGES = ['F.Silkscreen', 'B.Silkscreen', 'F.Mask', 'B.Mask', 'F.Fab', 'B.Fab'];

// Fatal checks read these, so the agent's settings can't lower them.
const FATAL_DRC_CHECKS = ['shorting_items', 'tracks_crossing', 'unconnected_items'];

class KicadVersionError extends Schema.TaggedError<KicadVersionError>()('KicadVersionError', {
	message: Schema.String
}) {}

const bySeverity = (violations: ReadonlyArray<Violation>) => ({
	errors: violations.filter((violation) => violation.severity === 'error').length,
	warnings: violations.filter((violation) => violation.severity === 'warning').length
});

// KiCad only warns about copper narrower than the board's own minimum connection width, but the fab has to make that copper.
const DRC_MANUFACTURING_ERRORS = ['connection_width'];

// The footprint differs from its library copy. That's an edit to the footprint, not a design fault.
const DRC_IGNORED = ['lib_footprint_mismatch'];

const classifyDrc = (violations: ReadonlyArray<Violation>) =>
	violations.flatMap((violation) =>
		DRC_IGNORED.includes(violation.type)
			? []
			: [
					DRC_MANUFACTURING_ERRORS.includes(violation.type)
						? { ...violation, severity: 'error' }
						: violation
				]
	);

const countByType = (violations: ReadonlyArray<Violation>) =>
	Object.fromEntries(
		[...Map.groupBy(violations, (violation) => violation.type)].map(([type, group]) => [
			type,
			group.length
		])
	);

const inspect = Effect.fn('inspect')(function* ({
	runId,
	kicadCli
}: {
	readonly runId: string;
	readonly kicadCli: string;
}) {
	const fs = yield* FileSystem.FileSystem;
	const { runDir, info, board, footprints, parts, copperLayers } = yield* readRun(runId);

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

	// DRC runs on a copy whose board minimums are raised to PCBWay's and whose exclusions are
	// cleared, so loosening or excluding rules doesn't hide copper the fab can't make. Board
	// minimums apply over netclasses and custom rules.
	yield* fs.copy(`${runDir}/output`, `${work}/output`);
	const checkedBoard = `${work}/output/${info.board}`;
	const projectPath = checkedBoard.replace(/\.kicad_pcb$/, '.kicad_pro');
	const project = yield* Schema.decodeEffect(Project)(yield* fs.readFileString(projectPath));
	const settings = project.board.design_settings;

	const floored = {
		...project,
		board: {
			...project.board,
			design_settings: {
				...settings,
				drc_exclusions: [],
				rules: {
					...settings.rules,
					...Object.fromEntries(
						PCBWAY_MINIMUMS.map(([rule, , minMm]) => [
							rule,
							Math.max(Number(settings.rules[rule] ?? 0), minMm)
						])
					)
				},
				rule_severities: {
					...settings.rule_severities,
					...Object.fromEntries(
						[...PCBWAY_MINIMUMS.map(([, check]) => check), ...FATAL_DRC_CHECKS].map((check) => [
							check,
							'error'
						])
					)
				}
			}
		}
	};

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

	const fab = yield* matchFab(
		kicadCli,
		board,
		`${runDir}/output/${info.fabZip}`,
		expectedLayers,
		work
	);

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
	yield* fs.remove(layers, { recursive: true, force: true });
	yield* fs.makeDirectory(layers, { recursive: true });

	for (const svg of yield* fs.readDirectory(`${work}/layers`)) {
		const png = svg.slice(prefix.length).replace(/\.svg$/, '.png');
		yield* run(
			ChildProcess.make`rsvg-convert -w 2400 -b white -o ${layers}/${png} ${work}/layers/${svg}`
		);
	}

	yield* updateMetrics(runId, {
		drc: {
			...bySeverity(classifyDrc(drc.violations)),
			unconnectedItems: drc.unconnected_items.length,
			schematicParityIssues: drc.schematic_parity.length,
			byType: countByType(drc.violations),
			shorts: shortedNets(drc.violations)
		},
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
