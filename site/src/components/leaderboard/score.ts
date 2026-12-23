const sum = (values: ReadonlyArray<number>) => values.reduce((total, value) => total + value, 0);

const mean = (values: ReadonlyArray<number>) => (values.length ? sum(values) / values.length : 0);

// A board with an unverified fatal check has no score. It sorts last and isn't ranked or averaged.
type Score = number | null;

export const byScore = (a: { score: Score }, b: { score: Score }) =>
	(b.score ?? -1) - (a.score ?? -1);

type Submission = { model: string; harness: string; task: string; score: Score };

export function pairAverages<T extends Submission>(entries: ReadonlyArray<T>) {
	const pairs = Map.groupBy(entries, (entry) => `${entry.model}/${entry.harness}`);

	return [...pairs].map(([key, boards]) => {
		const tasks = Map.groupBy(boards, (board) => board.task);

		const scores = [...tasks.values()].flatMap((group) => {
			const values = group.flatMap((board) => (board.score === null ? [] : [board.score]));

			return values.length ? [mean(values)] : [];
		});

		return {
			key,
			boards,
			harness: boards[0].harness,
			model: boards[0].model,
			tasks: tasks.size,
			score: scores.length ? mean(scores) : null
		};
	});
}

// Scores that print the same to one decimal share a rank.
export function ranks(rows: ReadonlyArray<{ runId: string; score: Score }>) {
	const ordered = rows
		.flatMap(({ runId, score }) => (score === null ? [] : [{ runId, score }]))
		.toSorted(byScore);

	const result = new Map<string, number>();
	let rank = 0;

	for (const [index, row] of ordered.entries()) {
		if (ordered[index - 1]?.score.toFixed(1) !== row.score.toFixed(1)) rank = index + 1;
		result.set(row.runId, rank);
	}

	return result;
}
