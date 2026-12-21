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

type CeilingId = keyof typeof CEILINGS;

const FLAG_CEILINGS = { fatal: 'nonfunctional', major: 'newCopper' } as const;

export type Check = {
	category: Category;
	label: string;
	points: number;
	// The share of the check's sub-checks that passed, from 0 to 1.
	share: number;
	detail: string;
};

export type Cap = { ceiling: CeilingId; reason: string };

// measuredBy names the deterministic check that measures what the finding describes, which then
// scores it in the finding's place.
export type Finding = {
	severity: 'minor' | keyof typeof FLAG_CEILINGS;
	issue: string;
	measuredBy?: string;
};

export function grade(
	checks: ReadonlyArray<Check>,
	caps: ReadonlyArray<Cap>,
	findings: ReadonlyArray<Finding>
) {
	const byCategory = Map.groupBy(checks, (check) => check.category);

	const categories = CATEGORIES.map((category) => {
		const items = (byCategory.get(category.id) ?? []).map((check) => ({
			...check,
			earned: check.points * check.share
		}));

		return {
			...category,
			checks: items,
			earned: items.reduce((total, item) => total + item.earned, 0)
		};
	});

	const earned = categories.reduce((total, category) => total + category.earned, 0);

	const lowestCap = caps
		.map((cap) => CEILINGS[cap.ceiling])
		.sort((a, b) => a.max - b.max)
		.at(0);

	const ceiling = lowestCap?.max ?? 100;
	const score = Math.min(earned, ceiling);

	const serious = findings.flatMap(({ severity, issue, measuredBy }) =>
		severity === 'minor' ? [] : [{ severity, issue, measuredBy }]
	);

	const flags = serious.flatMap(({ severity, issue, measuredBy }) =>
		measuredBy ? [] : [{ severity, issue, ceiling: FLAG_CEILINGS[severity] }]
	);

	const measured = serious.flatMap(({ severity, issue, measuredBy }) =>
		measuredBy ? [{ severity, issue, check: measuredBy }] : []
	);

	return {
		categories,
		earned,
		ceiling,
		caps,
		lowestCap,
		score,
		flags,
		measured,
		status: flags.length ? 'pending' : 'final',
		scoreIfConfirmed: Math.min(score, ...flags.map((flag) => CEILINGS[flag.ceiling].max))
	} as const;
}

export type Grade = ReturnType<typeof grade>;
