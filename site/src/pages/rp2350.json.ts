import { submissions } from '../data/qualification';

export function GET() {
	return Response.json({
		policy: 'rp2350-task-success',
		submissions: submissions.map(({ run, ...result }) => ({
			id: run.id,
			score: run.grade.score,
			effort: run.effort,
			attempt: run.attempt,
			...result,
			minutes: run.metrics.minutes,
			costUsd: run.metrics.costUsd,
			metrics: run.files.metrics,
			report: `/runs/${run.id}`
		}))
	});
}
