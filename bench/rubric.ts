export const LIMITS = { catastrophic: 0, fundamental: 30, major: 85 } as const;

export type Severity = keyof typeof LIMITS;

export type Check = {
	label: string;
	points: number;
	// Fraction of points earned, from 0 to 1.
	share: number;
	detail: string;
	status?: Status;
	// A missed specification can cost its own points without blocking use.
	required?: boolean;
	severity?: Severity;
};

// Ordered from best to worst. Missing evidence isn't proof of failure.
export const STATUSES = ['passed', 'unverified', 'failed'] as const;

export type Status = (typeof STATUSES)[number];

export const severity = (status: Status) => STATUSES.indexOf(status);

export const worst = (statuses: ReadonlyArray<Status>): Status =>
	statuses.reduce((a, b) => (severity(a) >= severity(b) ? a : b), 'passed');

export type Fatal = { label: string; status: Status; detail: string };

export function scored(finding: Fatal, points: number, severity?: Severity): Check & Fatal {
	return { ...finding, points, severity, share: Number(finding.status === 'passed') };
}

function scoreCheck(check: Check) {
	const { label, points, share, status } = check;

	if (!(points > 0 && share >= 0 && share <= 1))
		throw new Error(`Invalid weight or share: ${label}`);

	if (status === 'unverified' && share !== 0)
		throw new Error(`Unverified check earned credit: ${label}`);

	return { ...check, earned: points * share };
}

const totalPoints = (checks: ReadonlyArray<Check>) =>
	checks.reduce((sum, check) => sum + check.points, 0);

// Pre-order qualification is independent of functional blockers and score limits.
export function grade(checks: ReadonlyArray<Check>, fatal: ReadonlyArray<Fatal> = []) {
	const scored = checks.map(scoreCheck);
	const available = totalPoints(checks);

	if (available !== 100) throw new Error(`Expected 100 rubric points, got ${available}`);

	const rawScore = scored.reduce((total, check) => total + check.earned, 0);
	const unknowns = scored.filter((check) => check.status === 'unverified');
	const coverage = 1 - totalPoints(unknowns) / available;

	const requirements = scored.filter((check) => check.severity || check.required);

	for (const check of requirements) {
		if (!check.status) throw new Error(`Missing functional verdict: ${check.label}`);
	}

	const missed = requirements.filter((check) => check.status === 'failed');

	const blockers = missed
		.filter((check): check is typeof check & { severity: Severity } => !!check.severity)
		.sort((a, b) => LIMITS[a.severity] - LIMITS[b.severity]);

	const limitingCheck = blockers.at(0);
	const limit = limitingCheck ? LIMITS[limitingCheck.severity] : available;
	const functional: Status = missed.length ? 'failed' : unknowns.length ? 'unverified' : 'passed';

	return {
		checks: scored,
		fatal,
		failed: fatal.filter((check) => check.status === 'failed'),
		unverified: fatal.filter((check) => check.status === 'unverified'),
		status: worst(fatal.map((check) => check.status)),
		rawScore,
		limit,
		coverage,
		functional,
		missed,
		blockers,
		limitingCheck,
		unknowns,
		score: Math.min(rawScore, limit)
	};
}

export type Grade = ReturnType<typeof grade>;
