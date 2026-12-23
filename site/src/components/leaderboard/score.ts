import type { Status } from '@pcbbench/bench/rubric';

const sum = (values: ReadonlyArray<number>) => values.reduce((total, value) => total + value, 0);

const mean = (values: ReadonlyArray<number>) => sum(values) / values.length;

// A board with an unverified fatal check has no score. It sorts last and isn't ranked or averaged.
type Score = number | null;

export const byScore = (a: { score: Score }, b: { score: Score }) =>
	(b.score ?? -1) - (a.score ?? -1);

// Only a proven success counts, so an unverified board counts against the rate.
const succeeded = (board: { success: Status }) => Number(board.success === 'passed');

export const successRate = (boards: ReadonlyArray<{ success: Status }>) =>
	mean(boards.map(succeeded));

// Task success ranks first and design quality breaks ties.
type Result = { score: Score; success: Status };

export const byResult = (a: Result, b: Result) => succeeded(b) - succeeded(a) || byScore(a, b);

export const pairsByResult = (
	a: { successRate: number; score: Score },
	b: { successRate: number; score: Score }
) => b.successRate - a.successRate || byScore(a, b);

type Submission = { model: string; harness: string; task: string; score: Score; success: Status };

export function pairAverages<T extends Submission>(entries: ReadonlyArray<T>) {
	const pairs = Map.groupBy(entries, (entry) => `${entry.model}/${entry.harness}`);

	return [...pairs].map(([key, boards]) => {
		const tasks = [...Map.groupBy(boards, (board) => board.task).values()];

		const scores = tasks.flatMap((group) => {
			const values = group.flatMap((board) => (board.score === null ? [] : [board.score]));

			return values.length ? [mean(values)] : [];
		});

		return {
			key,
			boards,
			harness: boards[0].harness,
			model: boards[0].model,
			scoredTasks: scores.length,
			successRate: mean(tasks.map(successRate)),
			score: scores.length ? mean(scores) : null
		};
	});
}

// Boards with the same task result and a score that prints the same to one decimal share a rank.
export function ranks(rows: ReadonlyArray<{ runId: string } & Result>) {
	const ordered = rows
		.flatMap(({ runId, score, success }) => (score === null ? [] : [{ runId, score, success }]))
		.toSorted(byResult);

	const result = new Map<string, number>();
	let rank = 0;

	for (const [index, row] of ordered.entries()) {
		const previous = ordered[index - 1];

		const tied =
			previous?.success === row.success && previous.score.toFixed(1) === row.score.toFixed(1);

		if (!tied) rank = index + 1;
		result.set(row.runId, rank);
	}

	return result;
}
