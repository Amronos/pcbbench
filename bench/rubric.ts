export const LIMITS = { catastrophic: 10, fundamental: 35, major: 70 } as const;

export type Severity = keyof typeof LIMITS;

export type Check = {
	label: string;
	points: number;
	// Fraction of points earned, from 0 to 1.
	share: number;
	detail: string;
	status?: Status;
	severity?: Severity;
};

// Ordered from best to worst. Missing evidence isn't proof of failure.
export const STATUSES = ['passed', 'unverified', 'failed'] as const;

export type Status = (typeof STATUSES)[number];

export const severity = (status: Status) => STATUSES.indexOf(status);

export const worst = (statuses: ReadonlyArray<Status>): Status =>
	statuses.reduce((a, b) => (severity(a) >= severity(b) ? a : b), 'passed');

export type Fatal = { label: string; status: Status; detail: string };

// Pre-order qualification is independent of functional blockers and score limits.
export function grade(checks: ReadonlyArray<Check>, fatal: ReadonlyArray<Fatal> = []) {
	const scored = checks.map((check) => {
		const { label, points, share } = check;

		if (!(points > 0 && share >= 0 && share <= 1))
			throw new Error(`Invalid weight or share: ${label}`);

		return { ...check, earned: points * share };
	});

	const available = checks.reduce((sum, check) => sum + check.points, 0);

	if (available !== 100) throw new Error(`Expected 100 rubric points, got ${available}`);

	const rawScore = scored.reduce((total, check) => total + check.earned, 0);
	const unknowns = scored.filter((check) => check.status === 'unverified');
	const coverage = 1 - unknowns.reduce((sum, check) => sum + check.points, 0) / available;

	const verdicts: Status[] = [];
	const blockers: typeof scored = [];
	let limit = 100;

	for (const check of scored) {
		if (!check.severity) continue;

		if (!check.status) throw new Error(`Missing functional verdict: ${check.label}`);

		verdicts.push(check.status);

		if (check.status === 'failed') {
			blockers.push(check);
			limit = Math.min(limit, LIMITS[check.severity]);
		}
	}

	return {
		checks: scored,
		fatal,
		failed: fatal.filter((check) => check.status === 'failed'),
		unverified: fatal.filter((check) => check.status === 'unverified'),
		status: worst(fatal.map((check) => check.status)),
		rawScore,
		limit,
		coverage,
		functional: worst(verdicts),
		blockers,
		unknowns,
		score: (rawScore * limit) / 100
	};
}

export type Grade = ReturnType<typeof grade>;
