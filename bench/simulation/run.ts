import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, FileSystem, Schema } from 'effect';
import { Command, Flag } from 'effect/cli';
import { ChildProcess } from 'effect/process';
import { parseFootprints } from '../board.ts';
import { run } from '../command.ts';
import { bank, deck, measurements, SimulationError } from './bank.ts';

const boards = [
	'backplane--gpt-6.3-astra/output/boards/adapter/adapter.kicad_pcb',
	'backplane--opus-5.6/output/boards/usbc-nvme/usbc-nvme.kicad_pcb',
	'claude-code--opus-5.6/output/NVMe_Adapter.kicad_pcb',
	'codex--gpt-6.3-astra/output/Reeds.kicad_pcb',
	'sprocket--gpt-6.3-astra/output/Stride.kicad_pcb',
	'sprocket--opus-5.6/output/nvme_adapter.kicad_pcb'
];

const simulate = Effect.fn('simulate')(function* (circuit: string) {
	const fs = yield* FileSystem.FileSystem;
	const cwd = yield* fs.makeTempDirectoryScoped();

	yield* fs.writeFileString(`${cwd}/pulse.cir`, circuit);

	const stdout = yield* run(ChildProcess.make('ngspice', ['-n', '-b', 'pulse.cir'], { cwd })).pipe(
		Effect.timeout('10 seconds')
	);

	const rows = stdout.matchAll(/^(idle|low|high|recovered)\s*=\s*(\S+)/gm);

	const result = yield* measurements(
		Object.fromEntries(Array.from(rows, ([, key, value]) => [key, Number(value)]))
	);

	if (Math.abs(result.idle - 3.294) > 0.00001 || Math.abs(result.recovered - result.idle) > 0.0001)
		return yield* new SimulationError({ message: 'Unexpected DC bias or incomplete recovery' });

	return result;
}, Effect.scoped);

const pulse = Effect.fn('pulse')(function* (values: number[], fraction: number) {
	const coarse = yield* simulate(deck(values, fraction, 4));
	const fine = yield* simulate(deck(values, fraction, 2));

	if (Math.max(Math.abs(coarse.low - fine.low), Math.abs(coarse.high - fine.high)) > 0.0001)
		return yield* new SimulationError({ message: 'Unstable extrema on timestep refinement' });

	return { minV: fine.low, maxV: fine.high };
});

const decodeBoard = Schema.decodeUnknownEffect(
	Schema.String.check(Schema.isPattern(/^\s*\(kicad_pcb\s/))
);

const benchmark = Effect.fn('benchmark')(function* ({ details }: { details: boolean }) {
	const fs = yield* FileSystem.FileSystem;
	const results = [];

	for (const board of boards) {
		const runId = `usb-nvme/${board.split('/')[0]}`;
		const text = yield* fs.readFileString(`${import.meta.dir}/../../runs/usb-nvme/${board}`);
		const pcb = yield* decodeBoard(text);
		const capacitors = yield* bank(parseFootprints(pcb.trim()));
		const values = capacitors.map((cap) => cap.uF);
		const nominalUf = Number(values.reduce((a, b) => a + b, 0).toFixed(3));
		const nominal = yield* pulse(values, 1);
		const halfCapacitance = yield* pulse(values, 0.5);

		const row = { runId, nominalUf, nominal, halfCapacitance };

		results.push(details ? { ...row, board: `runs/usb-nvme/${board}`, capacitors } : row);
	}

	yield* Console.log(JSON.stringify(results, null, 2));
});

const details = Flag.Boolean('details').pipe(
	Flag.withDescription('Include board paths and individual capacitor values'),
	Flag.withDefault(false)
);

Command.make('pulse', { details }, benchmark).pipe(
	Command.run({ version: '0.0.0' }),
	Effect.provide(BunServices.layer),
	BunRuntime.runMain
);
