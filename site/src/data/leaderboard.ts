import { getImage } from 'astro:assets';
import { HARNESSES, MODELS } from './catalog';
import { runs, tasks } from './runs';

// Everything the leaderboard island needs, small enough to serialise into the page.
export const leaderboard = {
	entries: await Promise.all(
		runs.map(async (run) => ({
			thumbnail: (await getImage({ src: run.renders.iso, width: 160, format: 'webp' })).src,
			runId: run.id,
			task: run.task,
			harness: run.harness.id,
			model: run.model.id,
			effort: run.effort,
			attempt: run.attempt,
			score: run.grade.score,
			failedFatal: run.grade.failed.map((check) => check.label).join(', ') || null,
			costUsd: run.metrics.costUsd,
			minutes: run.metrics.minutes
		}))
	),
	tasks: tasks.filter((task) => task.runs.length).map(({ id, name }) => ({ id, name })),
	harnesses: Object.entries(HARNESSES).flatMap(([id, { name }]) =>
		runs.some((run) => run.harness.id === id) ? [{ id, name }] : []
	),
	models: Object.entries(MODELS).flatMap(([id, { name }]) =>
		runs.some((run) => run.model.id === id) ? [{ id, name }] : []
	)
};

export type LeaderboardData = typeof leaderboard;

export type LeaderboardEntry = LeaderboardData['entries'][number];

// Vercel builds without the git history, so this is the day the newest run finished.
export const lastUpdated = runs
	.map((run) => run.metrics.finishedAt.slice(0, 10))
	.reduce((latest, day) => (day > latest ? day : latest));
