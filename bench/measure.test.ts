import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect, FileSystem } from 'effect';
import { checkDeliverables, measureBoard, readCheckedRun } from './measure.ts';
import { hasOrderFiles } from './runs.ts';

test('a draft without a placement file or README retains BOM and fabrication comparisons', async () => {
	const info = {
		board: 'board.kicad_pcb',
		versions: { kicad: '11' },
		bom: 'bom.csv',
		placement: null,
		fabZip: 'fab.zip'
	};

	const drc = { errors: 0, unconnectedItems: 0 };
	const fab = { layersDiffering: ['F.Cu'], layersMissing: [] };

	const files = new Map([
		['info.json', JSON.stringify(info)],
		['metrics.json', JSON.stringify({ boardCost: null, drc, fab })],
		['board.kicad_pcb', '(kicad_pcb (footprint "R_0402" (at 1 2) (property "Reference" "R1")))'],
		['bom.csv', 'Designator,Qty,MPN\nR1,1,ABC']
	]);

	const fs = FileSystem.makeNoop({
		exists: () => Effect.succeed(false),
		readFileString: (path) => Effect.succeed(files.get(path.split('/').at(-1)!)!)
	});

	const program = Effect.gen(function* () {
		const run = yield* readCheckedRun('draft');
		expect(hasOrderFiles(run.info)).toBe(false);
		expect((yield* checkDeliverables(run)).readme).toBe(false);

		return yield* measureBoard(run);
	});

	const result = await Effect.runPromise(
		program.pipe(
			Effect.provideService(FileSystem.FileSystem, fs),
			Effect.provide(BunServices.layer)
		)
	);

	expect(result.needsFixes.bomLines.total).toBe(1);
	expect(result.needsFixes.board).toEqual(['fab layers differing from the board: F.Cu']);
	expect(result.needsFixes.assembly).toContain('No placement file');
	expect(result.placement).toBeUndefined();
});
