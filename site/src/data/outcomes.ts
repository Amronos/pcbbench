import { reliability, unsuccessful } from '@pcbbench/bench/outcomes';
import { submissions } from './qualification';

export const outcomes = reliability([
	...submissions.map(({ run, status }) => ({
		...run.setup,
		outcome: status,
		costUsd: run.metrics.costUsd,
		minutes: run.metrics.minutes
	})),
	...unsuccessful
]);
