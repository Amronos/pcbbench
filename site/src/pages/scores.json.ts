import { LIMITS } from '@pcbbench/bench/rubric';
import { runs } from '../data/runs';

export function GET() {
	return Response.json({
		limits: LIMITS,
		submissions: runs.map(({ id, task, rank, grade }) => ({
			id,
			task,
			rank,
			score: grade.score,
			rawScore: grade.rawScore,
			limit: grade.limit,
			functional: grade.functional,
			coverage: grade.coverage,
			checks: grade.checks
		}))
	});
}
