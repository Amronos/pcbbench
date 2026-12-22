import { Schema } from 'effect';
import { registerRuns, run, RunConfig } from '../runs.ts';
import unsuccessfulRecords from './unsuccessful.json';

const Measurement = Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)));

const Unsuccessful = Schema.Struct({
	...RunConfig.fields,
	costUsd: Measurement,
	minutes: Measurement,
	outcome: Schema.Literals(['timeout', 'crash', 'incomplete'])
});

export type Attempt = Omit<typeof Unsuccessful.Type, 'outcome'> & {
	outcome: typeof Unsuccessful.Type.outcome | 'pass' | 'blocked' | 'unknown';
};

export const decodeUnsuccessful = Schema.decodeUnknownSync(Schema.Array(Unsuccessful), {
	onExcessProperty: 'error'
});

export const unsuccessful = decodeUnsuccessful(unsuccessfulRecords);

function summarize(attempts: readonly Attempt[]) {
	const counts = { pass: 0, blocked: 0, unknown: 0, timeout: 0, crash: 0, incomplete: 0 };
	let knownCostUsd = 0;
	let unknownCosts = 0;

	for (const { outcome, costUsd } of attempts) {
		counts[outcome]++;

		if (costUsd === null) unknownCosts++;
		else knownCostUsd += costUsd;
	}

	const times = attempts.flatMap(({ minutes }) => minutes ?? []).sort((a, b) => a - b);
	const middle = (times.length - 1) / 2;

	const medianMinutes =
		times.length > 0 && times.length === attempts.length
			? (times[Math.floor(middle)] + times[Math.ceil(middle)]) / 2
			: null;

	return {
		attempts: attempts.length,
		medianMinutes,
		submissions: counts.pass + counts.blocked + counts.unknown,
		...counts,
		knownCostUsd,
		unknownCosts,
		costPerPassUsd: counts.pass && !unknownCosts ? knownCostUsd / counts.pass : null
	};
}

function configuration({ task, harness, model, machine, effort }: Attempt) {
	return { task, harness, model, machine, effort };
}

export function reliability(records: readonly Attempt[]) {
	const attempts = registerRuns(
		records.map((record) => {
			const { task, harness, model, machine, outcome, costUsd, minutes } = record;

			return { ...run(task, harness, model, machine, record), outcome, costUsd, minutes };
		})
	);

	const groups = Map.groupBy(attempts, (record) => JSON.stringify(configuration(record)));

	return {
		scope: 'published-sample',
		attempts,
		totals: summarize(attempts),
		groups: Array.from(groups.values(), (group) => ({
			...configuration(group[0]),
			...summarize(group)
		}))
	};
}
