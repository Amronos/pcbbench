import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect, FileSystem } from 'effect';
import { calibrateReference } from './calibrate.ts';
import { REFERENCES, referencePaths } from './references.ts';

const fs = await Effect.runPromise(FileSystem.FileSystem.pipe(Effect.provide(BunServices.layer)));

for (const reference of REFERENCES) {
	const fetched = await Effect.runPromise(fs.exists(referencePaths(reference).fetched));

	test.skipIf(!fetched)(
		`${reference.id}: detects injected defects and accepts the correctly wired TVS`,
		async () => {
			const { published, drc, defects } = await Effect.runPromise(
				calibrateReference(reference, 'kicad-cli').pipe(Effect.provide(BunServices.layer))
			);

			expect(published.measured.returnPaths.microSD).toMatchObject({ coverage: null, share: 0 });
			expect(published.checks['microSD signal return paths']?.status).toBe('unverified');

			const narrow = drc.defects.find((row) => row.id === 'track-0.06mm');
			const open = drc.defects.find((row) => row.id === 'track-open');
			const short = drc.defects.find((row) => row.id === 'track-shorted-to-gnd');

			expect(narrow).toMatchObject({ errorsByType: { track_width: 1 }, after: 0 });
			expect(open?.unconnectedItems).toBeGreaterThan(0);
			expect(short?.shorts).toContainEqual(
				expect.arrayContaining(['GND', expect.stringMatching(/QSPI_S?CLK/)])
			);

			expect(defects.find((row) => row.id === 'crystal-load-caps-47p')?.status).toBe('unverified');
			expect(defects.find((row) => row.id === 'xin-open')?.status).toBe('failed');
			expect(defects.find((row) => row.id === 'tvs-correct')).toMatchObject({
				before: 1,
				after: 1
			});
		},
		// Four sequential KiCad DRC runs with zone refills can exceed a minute under load.
		300_000
	);
}
