import { expect, test } from 'bun:test';
import { pairAverages, ranks } from './score';

test('boards rank by task success, then quality, with ties at displayed precision', () => {
	const rows = [
		{ runId: 'succeeded', score: 60, success: 'passed' },
		{ runId: 'second', score: 90.01, success: 'failed' },
		{ runId: 'third', score: 90.04, success: 'failed' },
		{ runId: 'unverified', score: null, success: 'unverified' }
	] as const;

	const positions = ranks(rows);

	expect(rows.map((board) => positions.get(board.runId))).toEqual([1, 2, 2, undefined]);
});

test('each model and harness pair averages tasks equally across attempts and efforts', () => {
	type Board = Parameters<typeof pairAverages>[0][number] & { effort: string };

	const base: Board = {
		model: 'a',
		harness: 'one',
		task: 'layout',
		effort: 'medium',
		score: 80,
		success: 'passed'
	};

	const boards: Board[] = [
		base,
		{ ...base, score: 60, effort: 'high', success: 'failed' },
		{ ...base, score: null, effort: 'low', success: 'unverified' },
		{ ...base, task: 'revision', score: 40 },
		{ ...base, harness: 'two', score: 85 },
		{ ...base, model: 'b', score: 90 },
		{ ...base, model: 'c', score: null, success: 'unverified' }
	];

	expect(
		pairAverages(boards).map((pair) => [
			pair.model,
			pair.harness,
			pair.scoredTasks,
			pair.successRate,
			pair.score
		])
	).toEqual([
		['a', 'one', 2, 2 / 3, 55],
		['a', 'two', 1, 1, 85],
		['b', 'one', 1, 1, 90],
		['c', 'one', 0, 0, null]
	]);
});
