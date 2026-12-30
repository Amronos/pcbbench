export type Check = {
	label: string;
	points: number;
	// The share of the check's sub-checks that passed, from 0 to 1.
	share: number;
	detail: string;
};

// From best to worst. `unverified` means the evidence can't show either way, such as a part the checks don't know.
export const STATUSES = ['passed', 'unverified', 'failed'] as const;

export type Status = (typeof STATUSES)[number];

export const severity = (status: Status) => STATUSES.indexOf(status);

export const worst = (statuses: ReadonlyArray<Status>): Status =>
	STATUSES[Math.max(0, ...statuses.map(severity))]!;

export type Fatal = { label: string; status: Status; detail: string };

// Fatal findings block pre-order qualification, not credit for unrelated work.
export function grade(checks: ReadonlyArray<Check>, fatal: ReadonlyArray<Fatal> = []) {
	for (const { label, points, share } of checks) {
		if (!(points > 0 && share >= 0 && share <= 1))
			throw new Error(`Invalid weight or share: ${label}`);
	}

	const available = checks.reduce((sum, check) => sum + check.points, 0);

	if (available !== 100) throw new Error(`Expected 100 rubric points, got ${available}`);

	const scored = checks.map((check) => ({ ...check, earned: check.points * check.share }));
	const earned = scored.reduce((total, check) => total + check.earned, 0);
	const status = worst(fatal.map((check) => check.status));

	return {
		checks: scored,
		fatal,
		failed: fatal.filter((check) => check.status === 'failed'),
		unverified: fatal.filter((check) => check.status === 'unverified'),
		status,
		score: earned
	};
}

export type Grade = ReturnType<typeof grade>;
