import { RUNS } from '@pcbbench/bench/runs';
import { decodeUnsuccessful, reliability } from '../../../bench/outcomes';
import unsuccessful from '../../../bench/outcomes/unsuccessful.json';
import { submissions } from './qualification';

const setups = new Map(RUNS.map((run) => [run.id, run]));

export const outcomes = reliability([
	...submissions.map(({ run, status }) => {
		const setup = setups.get(run.id);

		if (!setup) throw new Error(`Unregistered submission: ${run.id}`);

		return {
			...setup,
			outcome: status,
			costUsd: run.metrics.costUsd,
			minutes: run.metrics.minutes
		};
	}),
	...decodeUnsuccessful(unsuccessful)
]);
