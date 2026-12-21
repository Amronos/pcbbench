import type { LeaderboardData, LeaderboardEntry } from '../../data/leaderboard';

type Scoring = Pick<LeaderboardData, 'groups' | 'gatePenalty'>;

// Weights are in the same order as `groups`.
export type Weights = ReadonlyArray<number>;

const sum = (values: ReadonlyArray<number>) => values.reduce((total, value) => total + value, 0);

const mean = (values: ReadonlyArray<number>) => (values.length ? sum(values) / values.length : 0);

export const isOfficialMix = (weights: Weights, groups: Scoring['groups']) =>
	groups.every((group, index) => weights[index] === group.points);

export function weightedScore(entry: LeaderboardEntry, scoring: Scoring, weights: Weights) {
	const totalWeight = sum(weights);

	const parts = scoring.groups.map((group, index) =>
		totalWeight ? (weights[index] * entry.shares[group.id] * 100) / totalWeight : 0
	);

	const raw = sum(parts);

	return entry.failedGates.length ? Math.max(0, raw - scoring.gatePenalty) : raw;
}

type Submission = { model: string; harness: string; task: string; score: number };

export function pairAverages<T extends Submission>(entries: ReadonlyArray<T>) {
	const pairs = Map.groupBy(entries, (entry) => `${entry.model}/${entry.harness}`);

	return [...pairs].map(([key, boards]) => {
		const tasks = Map.groupBy(boards, (board) => board.task);
		const scores = [...tasks.values()].map((group) => mean(group.map((board) => board.score)));

		return {
			key,
			boards,
			harness: boards[0].harness,
			model: boards[0].model,
			tasks: tasks.size,
			score: mean(scores)
		};
	});
}

// Scores that print the same to one decimal share a rank.
export function ranks(rows: ReadonlyArray<{ runId: string; score: number }>) {
	const ordered = rows.toSorted((a, b) => b.score - a.score);
	const result = new Map<string, number>();
	let rank = 0;

	for (const [index, row] of ordered.entries()) {
		if (ordered[index - 1]?.score.toFixed(1) !== row.score.toFixed(1)) rank = index + 1;
		result.set(row.runId, rank);
	}

	return result;
}
