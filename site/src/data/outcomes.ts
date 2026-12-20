import { decodeUnsuccessful, reliability } from '../../../bench/outcomes';
import unsuccessful from '../../../bench/outcomes/unsuccessful.json';
import { submissions } from './qualification';

export const outcomes = reliability([
	...submissions.map(({ run, status }) => ({
		...run.setup,
		outcome: status,
		costUsd: run.metrics.costUsd,
		minutes: run.metrics.minutes
	})),
	...decodeUnsuccessful(unsuccessful)
]);
