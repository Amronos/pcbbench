import { expect, test } from 'bun:test';
import { pairAverages, ranks } from './score';

test('boards with the same displayed score share a rank', () => {
	const rows = [
		{ runId: 'first', score: 60 },
		{ runId: 'second', score: 90.01 },
		{ runId: 'third', score: 90.04 },
		{ runId: 'fourth', score: 0 }
	];

	const positions = ranks(rows);

	expect(rows.map((board) => positions.get(board.runId))).toEqual([3, 1, 1, 4]);
});

test('each model and harness pair averages tasks equally across attempts and efforts', () => {
	const base = {
		model: 'a',
		harness: 'one',
		task: 'layout',
		effort: 'medium',
		score: 80,
		rawScore: 80,
		coverage: 1
	};

	const boards = [
		base,
		{ ...base, score: 70, effort: 'high' },
		{ ...base, task: 'revision', score: 35, rawScore: 60, coverage: 0.5 },
		{ ...base, harness: 'two', score: 85, rawScore: 85 },
		{ ...base, model: 'b', score: 90, rawScore: 90 },
		{ ...base, model: 'c', score: 0, rawScore: 0 }
	];

	const pairs = pairAverages(boards);
	expect(pairs[0]).toMatchObject({ rawScore: 70, coverage: 0.75 });
	expect(pairs.map((pair) => [pair.model, pair.harness, pair.scoredTasks, pair.score])).toEqual([
		['a', 'one', 2, 55],
		['a', 'two', 1, 85],
		['b', 'one', 1, 90],
		['c', 'one', 1, 0]
	]);
});
