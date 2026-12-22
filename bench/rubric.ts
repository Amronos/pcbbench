export type Check = {
	label: string;
	points: number;
	// The share of the check's sub-checks that passed, from 0 to 1.
	share: number;
	detail: string;
};

export type Fatal = { label: string; pass: boolean; detail: string };

export function grade(checks: ReadonlyArray<Check>, fatal: ReadonlyArray<Fatal>) {
	const scored = checks.map((check) => ({ ...check, earned: check.points * check.share }));
	const earned = scored.reduce((total, check) => total + check.earned, 0);
	const failed = fatal.filter((check) => !check.pass);

	return {
		checks: scored,
		fatal,
		failed,
		earned,
		score: failed.length ? 0 : earned
	};
}

export type Grade = ReturnType<typeof grade>;
