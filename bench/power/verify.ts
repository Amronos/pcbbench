import { Schema } from 'effect';

const Amount = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));

const Rail = Schema.Struct({
	sources: Schema.NonEmptyArray(Schema.NonEmptyString),
	loads: Schema.Record(Schema.NonEmptyString, Amount).check(Schema.isMinProperties(1)),
	max_drop_mv: Amount
});

export const Requirements = Schema.Struct({
	nets: Schema.Record(Schema.NonEmptyString, Rail).check(Schema.isMinProperties(1))
});

const Net = Schema.Struct({
	net: Schema.NonEmptyString,
	complete: Schema.Boolean,
	incomplete: Schema.Array(Schema.String),
	errors: Schema.Array(Schema.String),
	stated_current_a: Amount,
	total_current_a: Amount,
	max_drop_mv: Schema.NullOr(Amount),
	loads: Schema.Array(
		Schema.Struct({
			pad: Schema.NonEmptyString,
			current_a: Amount,
			unreached: Schema.optional(Schema.Boolean),
			drop_mv: Schema.optional(Amount)
		})
	),
	vias: Schema.Array(
		Schema.Struct({
			at: Schema.Tuple([Schema.Finite, Schema.Finite]),
			current_a: Amount,
			rating_a: Amount,
			over: Schema.Boolean
		})
	)
});

export const Report = Schema.Struct({
	complete: Schema.Boolean,
	unknown_nets: Schema.Array(Schema.String),
	nets: Schema.Array(Net)
});

function checkLoads(net: typeof Net.Type, rail: typeof Rail.Type) {
	const issues: string[] = [];
	const remaining = new Map(Object.entries(rail.loads));
	let worst = 0;
	let solved = 0;

	for (const load of net.loads) {
		const expected = remaining.get(load.pad);

		if (expected === undefined) issues.push(`${load.pad}: unexpected or duplicate load`);
		else if (expected !== load.current_a) {
			issues.push(`${load.pad}: expected ${expected} A, got ${load.current_a} A`);
		}

		remaining.delete(load.pad);

		if (load.unreached || load.drop_mv === undefined) {
			issues.push(`${load.pad}: unsolved`);
			continue;
		}

		solved += load.current_a;
		worst = Math.max(worst, load.drop_mv);

		if (load.drop_mv > rail.max_drop_mv) {
			issues.push(`${load.pad}: ${load.drop_mv} mV exceeds ${rail.max_drop_mv} mV`);
		}
	}

	for (const pad of remaining.keys()) issues.push(`${pad}: missing load`);

	if (net.max_drop_mv !== worst) issues.push('inconsistent maximum drop');

	// KRT rounds both aggregate currents to six decimal places.
	if (
		net.total_current_a !== net.stated_current_a ||
		Math.abs(solved - net.total_current_a) > 0.00000051
	) {
		issues.push('inconsistent current totals');
	}

	return issues;
}

function checkRail(net: typeof Net.Type, rail: typeof Rail.Type | undefined) {
	const issues = rail ? checkLoads(net, rail) : ['unexpected or duplicate net'];

	if (!net.complete || net.incomplete.length || net.errors.length) issues.push('incomplete solve');

	for (const via of net.vias) {
		if (via.over || via.current_a > via.rating_a) {
			issues.push(`via (${via.at.join(', ')}): ${via.current_a} A over ${via.rating_a} A rating`);
		}
	}

	return issues.map((issue) => `${net.net}: ${issue}`);
}

export function verifyPower(requirements: typeof Requirements.Type, report: typeof Report.Type) {
	const remaining = new Map(Object.entries(requirements.nets));
	const issues = report.unknown_nets.map((name) => `${name}: unknown net`);

	if (!report.complete) issues.push('incomplete report');

	for (const net of report.nets) {
		issues.push(...checkRail(net, remaining.get(net.net)));
		remaining.delete(net.net);
	}

	for (const name of remaining.keys()) issues.push(`${name}: missing net`);

	return { pass: issues.length === 0, issues };
}
