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
		score: 80
	};

	const boards = [
		base,
		{ ...base, score: 70, effort: 'high' },
		{ ...base, task: 'revision', score: 35 },
		{ ...base, harness: 'two', score: 85 },
		{ ...base, model: 'b', score: 90 },
		{ ...base, model: 'c', score: 0 }
	];

	const pairs = pairAverages(boards, 2);

	expect(pairs.map((pair) => [pair.model, pair.harness, pair.scoredTasks, pair.score])).toEqual([
		['a', 'one', 2, 55],
		['b', 'one', 1, 90],
		['a', 'two', 1, 85],
		['c', 'one', 1, 0]
	]);
});
