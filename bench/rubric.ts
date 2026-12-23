export type Check = {
	category: string;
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

// A proven fatal failure scores 0. A board with an unverified fatal check gets no score, so it
// can't be ranked until someone settles the check.
export function grade(checks: ReadonlyArray<Check>, fatal: ReadonlyArray<Fatal>) {
	const scored = checks.map((check) => ({ ...check, earned: check.points * check.share }));
	const earned = scored.reduce((total, check) => total + check.earned, 0);
	const status = worst(fatal.map((check) => check.status));

	return {
		checks: scored,
		fatal,
		failed: fatal.filter((check) => check.status === 'failed'),
		unverified: fatal.filter((check) => check.status === 'unverified'),
		earned,
		status,
		score: { passed: earned, failed: 0, unverified: null }[status]
	};
}

export type Grade = ReturnType<typeof grade>;
