import { expect, test } from 'bun:test';
import { pairAverages, ranks } from './score';

test('each board ranks separately, with ties at displayed precision', () => {
	const rows = [
		{ runId: 'first', score: 60 },
		{ runId: 'second', score: 90.01 },
		{ runId: 'third', score: 90.04 }
	];

	const positions = ranks(rows);

	expect(rows.map((board) => positions.get(board.runId))).toEqual([3, 1, 1]);
});

test('each model and harness pair averages tasks equally across attempts and efforts', () => {
	const base = { model: 'a', harness: 'one', task: 'layout', reasoning: 'medium', score: 80 };

	const boards = [
		base,
		{ ...base, score: 60, reasoning: 'high' },
		{ ...base, task: 'revision', score: 40 },
		{ ...base, harness: 'two', score: 85 },
		{ ...base, model: 'b', score: 90 }
	];

	expect(
		pairAverages(boards).map(({ model, harness, tasks, score }) => [model, harness, tasks, score])
	).toEqual([
		['a', 'one', 2, 55],
		['a', 'two', 1, 85],
		['b', 'one', 1, 90]
	]);
});
