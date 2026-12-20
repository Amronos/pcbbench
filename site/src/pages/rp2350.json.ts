import { submissions } from '../data/qualification';

export function GET() {
	return Response.json({
		policy: 'rp2350-preorder-v1',
		submissions: submissions.map(({ run, ...result }) => ({
			id: run.id,
			score: run.metrics.score.total,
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
