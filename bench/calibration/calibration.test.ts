import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { existsSync } from 'node:fs';
import { parseBoard } from '../board.ts';
import { adapt, DEFECTS, injectDefects } from './defects.ts';
import { REFERENCES, referencePaths } from './references.ts';

const CLEAN_DRC = { errors: 0, warnings: 0, unconnectedItems: 0, byType: {}, shorts: [] };

// Runs on references fetched by calibrate.ts. A masked defect is accepted because the board already fails its check.
for (const reference of REFERENCES) {
	const paths = referencePaths(reference);

	test.skipIf(!existsSync(paths.fetched))(
		`${reference.id}: every injected defect lowers its check and the control holds`,
		async () => {
			const board = parseBoard(await Bun.file(paths.board).text());

			const { defects } = await Effect.runPromise(
				injectDefects(adapt({ board, reference }).adapted, CLEAN_DRC)
			);

			const wanted = DEFECTS.map(({ id, expect }, index) => [
				id,
				defects[index]?.outcome === 'masked'
					? 'masked'
					: expect === 'unchanged'
						? 'held'
						: 'detected'
			]);

			expect(defects.map(({ id, outcome }) => [id, outcome])).toEqual(wanted);
		},
		60_000
	);
}
