import { getImage } from 'astro:assets';
import { limitingCheck } from '../components/leaderboard/score';
import { HARNESSES, MODELS } from './catalog';
import { runs, tasks } from './runs';

export const leaderboard = {
	entries: await Promise.all(
		runs.map(async (run) => ({
			thumbnail: (await getImage({ src: run.renders.iso, width: 160, format: 'webp' })).src,
			runId: run.id,
			rank: run.rank,
			task: run.task,
			harness: run.harness.id,
			model: run.model.id,
			effort: run.effort,
			attempt: run.attempt,
			score: run.grade.score,
			issue:
				limitingCheck(run.grade)?.label ??
				run.grade.missed[0]?.label ??
				run.grade.unknowns.find((check) => check.severity)?.label ??
				run.grade.unknowns[0]?.label,
			functional: run.grade.functional,
			costUsd: run.metrics.costUsd,
			minutes: run.metrics.minutes
		}))
	),
	tasks: tasks.filter((task) => task.runs.length).map(({ id, name }) => ({ id, name })),
	harnesses: Object.entries(HARNESSES).map(([id, { name }]) => ({ id, name })),
	models: Object.entries(MODELS).map(([id, { name }]) => ({ id, name }))
};

export type LeaderboardData = typeof leaderboard;

export type LeaderboardEntry = LeaderboardData['entries'][number];

// Vercel builds without the git history, so this is the day the newest run finished.
export const lastUpdated = runs
	.map((run) => run.metrics.finishedAt.slice(0, 10))
	.reduce((latest, day) => (day > latest ? day : latest));
