import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, FileSystem, Schema } from 'effect';
import { Command, Flag } from 'effect/cli';
import { ChildProcess } from 'effect/process';
import { parseFootprints } from '../board.ts';
import { run } from '../command.ts';
import { bank, deck, measurements, SimulationError } from './bank.ts';
import { powerBoards, extract, powerDeck, powerMeasurements, verify } from './power.ts';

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

	const rows = stdout.matchAll(/^([a-z]+)\s*=\s*(\S+)/gm);

	return Object.fromEntries(Array.from(rows, ([, key, value]) => [key, Number(value)]));
}, Effect.scoped);

const socketPulse = Effect.fn('socketPulse')(function* (circuit: string) {
	const result = yield* measurements(yield* simulate(circuit));

	if (Math.abs(result.idle - 3.294) > 0.00001 || Math.abs(result.recovered - result.idle) > 0.0001)
		return yield* new SimulationError({ message: 'Unexpected DC bias or incomplete recovery' });

	return result;
});

const pulse = Effect.fn('pulse')(function* (values: number[], fraction: number) {
	const coarse = yield* socketPulse(deck(values, fraction, 4));
	const fine = yield* socketPulse(deck(values, fraction, 2));

	if (Math.max(Math.abs(coarse.low - fine.low), Math.abs(coarse.high - fine.high)) > 0.0001)
		return yield* new SimulationError({ message: 'Unstable extrema on timestep refinement' });

	return { minV: fine.low, maxV: fine.high };
});

const decodeBoard = Schema.decodeUnknownEffect(
	Schema.String.check(Schema.isPattern(/^\s*\(kicad_pcb\s/))
);

const benchmark = Effect.fn('benchmark')(function* ({
	details,
	power
}: {
	details: boolean;
	power: boolean;
}) {
	const fs = yield* FileSystem.FileSystem;
	const results = [];
	const task = power ? 'rp2350-devboard' : 'usb-nvme';

	for (const board of power ? powerBoards : boards) {
		const runId = `${task}/${board.split('/')[0]}`;
		const path = `runs/${task}/${board}`;
		const text = yield* fs.readFileString(`${import.meta.dir}/../../${path}`);
		const pcb = yield* decodeBoard(text);
		const parts = parseFootprints(pcb.trim());

		if (power) {
			const inputs = yield* extract(parts);
			const coarse = yield* powerMeasurements(yield* simulate(powerDeck(inputs, 2)));
			const fine = yield* powerMeasurements(yield* simulate(powerDeck(inputs, 1)));
			const metrics = yield* verify(inputs, coarse, fine);
			const row = { runId, ...metrics };

			results.push(details ? { ...row, board: path, inputs } : row);
			continue;
		}

		const capacitors = yield* bank(parts);
		const values = capacitors.map((cap) => cap.uF);
		const nominalUf = Number(values.reduce((a, b) => a + b, 0).toFixed(3));
		const nominal = yield* pulse(values, 1);
		const halfCapacitance = yield* pulse(values, 0.5);

		const row = { runId, nominalUf, nominal, halfCapacitance };

		results.push(details ? { ...row, board: path, capacitors } : row);
	}

	yield* Console.log(JSON.stringify(results, null, 2));
});

const details = Flag.Boolean('details').pipe(
	Flag.withDescription('Include board paths and extracted component values'),
	Flag.withDefault(false)
);

const power = Flag.Boolean('power').pipe(
	Flag.withDescription('Run RP2350 supply and battery fixtures'),
	Flag.withDefault(false)
);

Command.make('pulse', { details, power }, benchmark).pipe(
	Command.run({ version: '0.0.0' }),
	Effect.provide(BunServices.layer),
	BunRuntime.runMain
);
