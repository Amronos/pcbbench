import { expect, test } from 'bun:test';
import { grade } from '@pcbbench/bench/rubric';
import { limitingCheck, pairAverages, ranks } from './score';

test('the reported failure is the one that set the penalty', () => {
	const failed = { points: 50, share: 0.5, status: 'failed', detail: '' } as const;

	const result = grade([
		{ ...failed, label: 'Routing', severity: 'major' },
		{ ...failed, label: 'Power', severity: 'catastrophic' }
	]);

	expect(limitingCheck(result)?.label).toBe('Power');
});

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

	const pairs = pairAverages(boards);

	expect(pairs.map((pair) => [pair.model, pair.harness, pair.scoredTasks, pair.score])).toEqual([
		['a', 'one', 2, 55],
		['a', 'two', 1, 85],
		['b', 'one', 1, 90],
		['c', 'one', 1, 0]
	]);
});
