import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect, FileSystem, Schema } from 'effect';
import { ChildProcess } from 'effect/process';
import { parseFootprints } from '../board.ts';
import { run } from '../command.ts';
import { extract, powerDeck, powerMeasurements } from './power.ts';

const kestrel = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const file = 'runs/rp2350-devboard/codex--gpt-6.3-astra/output/Kestrel.kicad_pcb';
	const text = yield* fs.readFileString(`${import.meta.dir}/../../${file}`);

	const pcb = yield* Schema.decodeUnknownEffect(
		Schema.String.check(Schema.isPattern(/^\s*\(kicad_pcb\s/))
	)(text);

	return parseFootprints(pcb.trim());
}).pipe(Effect.provide(BunServices.layer));

test('Kestrel connects the filtered divider to ADC3 and programs fast charge via ISET', async () => {
	const parts = await Effect.runPromise(kestrel);
	const input = Effect.runSync(extract(parts));

	expect(input).toMatchObject({
		adc: 'U1.43',
		upper: { ref: 'R13', ohms: 100000 },
		lower: { ref: 'R14', ohms: 100000 },
		filter: [{ ref: 'C23', uF: 0.1 }],
		charge: { iset: { ref: 'R11', ohms: 3000 }, battery: [{ ref: 'C21', uF: 4.7 }] }
	});
	expect(powerDeck(input, 1)).toContain('Crail rail 0 50.7u');
});

test('rejects a missing divider leg and a directive in the ISET value', async () => {
	const parts = await Effect.runPromise(kestrel);
	const open = parts.filter((p) => p.ref !== 'R14');
	const injected = parts.map((p) => (p.ref === 'R11' ? { ...p, value: '3k\n.include bad' } : p));

	expect(() => Effect.runSync(extract(open))).toThrow('Expected one resistor');
	expect(() => Effect.runSync(extract(injected))).toThrow('Unsupported resistance R11');
});

test('rejects a failed ngspice crossing measurement', () => {
	const values = { start: 0.001, minimum: 3.24, finalrail: 3.3, monitor: 2.1, settled: NaN };

	expect(() => Effect.runSync(powerMeasurements(values))).toThrow('settled');
});

for (const [snapshot, flags] of [
	['power.json', ['--power']],
	['results.json', []]
] as const) {
	test.skipIf(!Bun.which('ngspice'))(
		`ngspice reproduces ${snapshot} from the submitted boards`,
		async () => {
			const compare = Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const expected = yield* fs.readFileString(`${import.meta.dir}/${snapshot}`);

				const stdout = yield* run(
					ChildProcess.make('bun', [`${import.meta.dir}/run.ts`, ...flags])
				);

				const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json));

				expect(yield* decode(stdout)).toEqual(yield* decode(expected));
			});

			await Effect.runPromise(compare.pipe(Effect.provide(BunServices.layer)));
		},
		90000
	);
}
