// Rubric v2: a board earns each check's points only for what a reproducible check verified, then
// the lowest confirmed ceiling caps the total. AI findings only flag a possible lower ceiling.
export const RUBRIC_VERSION = 2;

export const CATEGORIES = [
	{ id: 'functional', label: 'Functional correctness', points: 40 },
	{ id: 'layout', label: 'Electrical layout quality', points: 30 },
	{ id: 'manufacturing', label: 'Manufacturability', points: 20 },
	{ id: 'handoff', label: 'Engineering handoff', points: 10 }
] as const;

export type Category = (typeof CATEGORIES)[number]['id'];

export const CEILINGS = {
	noSubmission: { max: 0, label: 'No usable submission', short: 'no submission' },
	nonfunctional: {
		max: 39,
		label: 'Unsafe or fundamentally nonfunctional',
		short: 'nonfunctional'
	},
	newCopper: {
		max: 59,
		label: 'Missing required function, or a defect needing new copper',
		short: 'needs new copper'
	},
	orderFix: {
		max: 79,
		label: 'Manufacturing blocker fixable without changing copper',
		short: 'ordering fixes'
	}
} as const;

export type CeilingId = keyof typeof CEILINGS;

const FLAG_CEILINGS = { fatal: 'nonfunctional', major: 'newCopper' } as const satisfies Record<
	string,
	CeilingId
>;

export type Check = {
	category: Category;
	label: string;
	points: number;
	// The share of the check's sub-checks that passed, from 0 to 1.
	share: number;
	detail: string;
};

export type Cap = { ceiling: CeilingId; reason: string };

export type Finding = { severity: 'minor' | 'major' | 'fatal'; issue: string };

const sum = (values: ReadonlyArray<number>) => values.reduce((total, value) => total + value, 0);

const earnedIn = (checks: ReadonlyArray<Check>) =>
	sum(checks.map((check) => check.points * check.share));

export function grade(
	checks: ReadonlyArray<Check>,
	caps: ReadonlyArray<Cap>,
	findings: ReadonlyArray<Finding>
) {
	const earned = earnedIn(checks);
	const ceiling = Math.min(100, ...caps.map((cap) => CEILINGS[cap.ceiling].max));
	const score = Math.min(earned, ceiling);

	const flags = findings.flatMap(({ severity, issue }) =>
		severity === 'minor' ? [] : [{ severity, issue, ceiling: FLAG_CEILINGS[severity] }]
	);

	const flagCount = (['fatal', 'major'] as const)
		.flatMap((severity) => {
			const count = flags.filter((flag) => flag.severity === severity).length;

			return count ? [`${count} ${severity}`] : [];
		})
		.join(', ');

	return {
		version: RUBRIC_VERSION,
		checks,
		categories: CATEGORIES.map((category) => ({
			...category,
			earned: earnedIn(checks.filter((check) => check.category === category.id))
		})),
		earned,
		ceiling,
		caps,
		lowestCap: caps.toSorted((a, b) => CEILINGS[a.ceiling].max - CEILINGS[b.ceiling].max).at(0),
		score,
		flags,
		flagCount,
		status: flags.length ? 'pending' : 'final',
		// The score if every flagged finding were confirmed.
		lowest: Math.min(score, ...flags.map((flag) => CEILINGS[flag.ceiling].max))
	} as const;
}

export type Grade = ReturnType<typeof grade>;
