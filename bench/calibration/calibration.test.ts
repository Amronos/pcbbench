import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect, FileSystem } from 'effect';
import { calibrateReference } from './calibrate.ts';
import { REFERENCES, referencePaths } from './references.ts';

const fs = await Effect.runPromise(FileSystem.FileSystem.pipe(Effect.provide(BunServices.layer)));

for (const reference of REFERENCES) {
	const fetched = await Effect.runPromise(fs.exists(referencePaths(reference).fetched));

	test.skipIf(!fetched)(
		`${reference.id}: every injected defect lowers its check and the control holds`,
		async () => {
			const { published, drc, defects } = await Effect.runPromise(
				calibrateReference(reference, 'kicad-cli').pipe(Effect.provide(BunServices.layer))
			);

			const passed = Object.values(published.fatal).filter((gate) => gate.status === 'passed');

			expect(passed).toHaveLength(5);
			expect(published.measured.returnPaths.microSD).toMatchObject({ coverage: null, share: 0 });
			expect(defects.find((row) => row.id === 'usb-connector-inset')?.before).toBe(1);

			const narrow = drc.defects.find((row) => row.id === 'track-0.06mm');
			const shorts = drc.defects.find((row) => row.id === 'track-shorted-to-gnd')?.shorts;

			expect(narrow?.errorsByType.track_width).toBe(1);
			expect(shorts).toContainEqual(
				expect.arrayContaining(['GND', expect.stringMatching(/QSPI_S?CLK/)])
			);

			expect(defects.filter((row) => row.outcome === 'detected')).toHaveLength(9);
			expect(defects.find((row) => row.id === 'tvs-correct')?.outcome).toBe('held');
		},
		60_000
	);
}
