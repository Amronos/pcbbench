import { Schema } from 'effect';
import { ModelId, ReasoningEffort, registerRuns, run, TaskId } from '../runs.ts';

const Measurement = Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)));

const fields = {
	task: TaskId,
	harness: Schema.Literals(['backplane', 'codex-desktop', 'codex-desktop-texttocad', 'sprocket']),
	model: ModelId,
	machine: Schema.Literals(['mac', 'linux']),
	effort: ReasoningEffort,
	attempt: Schema.Int.check(Schema.isGreaterThan(0)),
	costUsd: Measurement,
	minutes: Measurement
};

const Unsuccessful = Schema.Struct({
	...fields,
	outcome: Schema.Literals(['timeout', 'crash', 'incomplete'])
});

export const Attempt = Schema.Union([
	Schema.Struct({ ...fields, outcome: Schema.Literals(['pass', 'blocked', 'unknown']) }),
	Unsuccessful
]);

export type Attempt = typeof Attempt.Type;

export const decodeUnsuccessful = Schema.decodeUnknownSync(Schema.Array(Unsuccessful), {
	onExcessProperty: 'error'
});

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
	const middle = Math.floor(times.length / 2);

	const medianMinutes =
		times.length && times.length === attempts.length
			? (times[middle] + times[Math.floor((times.length - 1) / 2)]) / 2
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
	const attempts = records.map((record) => {
		const { task, harness, model, machine, outcome, costUsd, minutes } = record;

		return { ...run(task, harness, model, machine, record), outcome, costUsd, minutes };
	});

	registerRuns(attempts);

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
