const mean = (values: ReadonlyArray<number>) =>
	values.reduce((total, value) => total + value, 0) / values.length;

export const shown = (score: number) => score.toFixed(1);

export const byScore = (a: { score: number }, b: { score: number }) => b.score - a.score;

type Submission = {
	model: string;
	harness: string;
	task: string;
	score: number;
	rawScore: number;
	coverage: number;
};

export function pairAverages<T extends Submission>(entries: ReadonlyArray<T>) {
	const pairs = Map.groupBy(entries, (entry) => `${entry.model}/${entry.harness}`);

	return [...pairs].map(([key, boards]) => {
		const tasks = [...Map.groupBy(boards, (board) => board.task).values()];

		const average = (metric: 'score' | 'rawScore' | 'coverage') =>
			mean(tasks.map((group) => mean(group.map((board) => board[metric]))));

		return {
			key,
			boards,
			harness: boards[0].harness,
			model: boards[0].model,
			scoredTasks: tasks.length,
			score: average('score'),
			rawScore: average('rawScore'),
			coverage: average('coverage')
		};
	});
}

// Scores that print the same to one decimal share a rank.
export function ranks(rows: ReadonlyArray<{ runId: string; score: number }>) {
	const ordered = rows.toSorted(byScore);

	const result = new Map<string, number>();
	let rank = 0;

	for (const [index, row] of ordered.entries()) {
		if (index === 0 || shown(ordered[index - 1].score) !== shown(row.score)) rank = index + 1;
		result.set(row.runId, rank);
	}

	return result;
}
