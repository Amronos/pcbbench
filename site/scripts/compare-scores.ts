import { z } from 'astro/zod';
import { shown } from '../src/components/leaderboard/score';

const Submission = z.object({
	id: z.string(),
	task: z.string(),
	rawScore: z.number(),
	limit: z.number(),
	score: z.number()
});

const { limits, submissions } = z
	.object({ limits: z.record(z.string(), z.number()), submissions: z.array(Submission).min(1) })
	.parse(await Bun.file(new URL('../dist/scores.json', import.meta.url)).json());

const methods = Object.entries({
	additive: (rawScore: number) => rawScore,
	veto: (rawScore: number, limit: number) => (limit < 100 ? 0 : rawScore),
	ceiling: (rawScore: number, limit: number) => Math.min(rawScore, limit),
	proportional: (rawScore: number, limit: number) => (rawScore * limit) / 100
});

for (const [task, group] of Map.groupBy(submissions, (run) => run.task)) {
	const rows = group.map(({ id, rawScore, limit, score }) => ({
		id,
		scores: Object.fromEntries(
			methods.map(([name, apply]) => [name, shown(apply(rawScore, limit))])
		),
		published: shown(score)
	}));

	const distinct = methods.map(([name]) => [
		name,
		new Set(rows.map((row) => row.scores[name])).size
	]);

	console.log(task);
	console.table(rows.map(({ id, scores, published }) => ({ id, ...scores, published })));
	console.log('Distinct displayed scores:', Object.fromEntries(distinct));
}

// Simulate the same four-point defect on every board, varying only its severity.
const scenarios = [100, ...Object.values(limits)].sort((a, b) => b - a);

console.table(
	scenarios.map((limit) => {
		const averages = methods.map(([name, apply]) => {
			const scores = submissions.map((run) =>
				apply(Math.max(0, run.rawScore - 4), Math.min(run.limit, limit))
			);

			return [name, shown(scores.reduce((sum, score) => sum + score, 0) / scores.length)];
		});

		return { limit, ...Object.fromEntries(averages) };
	})
);
