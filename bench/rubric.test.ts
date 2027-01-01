import { expect, test } from 'bun:test';
import { parseBoard } from './board.ts';
import { commonChecks } from './common.ts';
import { type Check, grade, LIMITS } from './rubric.ts';

const check = { label: 'Task', points: 70, share: 0.5, detail: 'Partial' };

function unfinishedBoard(shorts: string[][] = []) {
	const evidence = {
		drc: {
			errors: 0,
			unconnectedItems: 418,
			byType: { silk_overlap: 2, track_dangling: 1 },
			shorts
		},
		erc: { errors: 6 },
		missing3dModels: { count: 0 },
		deliverables: { readme: true, schematic: true, projectFile: true, fabFolder: false }
	};

	return grade([check, ...commonChecks(evidence, parseBoard('(kicad_pcb)'))]);
}

test('an unfinished board earns credit for the available evidence', () => {
	// Partial task, no shorts and clean process-rule checks. No credit for file counts.
	expect(unfinishedBoard().rawScore).toBe(35 + 5 + 4);
});

test('a supply short to ground is catastrophic and a signal short is major', () => {
	expect(unfinishedBoard([['/port/VBUS', 'GND']])).toMatchObject({
		functional: 'failed',
		limit: LIMITS.catastrophic
	});
	expect(unfinishedBoard([['/port/D+', '/port/D-']]).limit).toBe(LIMITS.major);
});

test('unresolved dependencies reduce coverage without proving failure', () => {
	const flash = {
		label: 'Boot ROM',
		points: 8,
		severity: 'fundamental',
		share: 0,
		detail: 'No ROM specification'
	} as const;

	const other = { ...check, points: 92, share: 1 };
	const unknown = grade([other, { ...flash, status: 'unverified' }]);

	expect(unknown).toMatchObject({ score: 92, functional: 'unverified', coverage: 0.92 });
	expect(grade([other, { ...flash, status: 'failed' }])).toMatchObject({
		rawScore: 92,
		limit: LIMITS.fundamental,
		functional: 'failed',
		coverage: 1
	});
	expect(() => grade([other, flash])).toThrow('Missing functional verdict');
});

test('a missed rating stays visible without capping unrelated work', () => {
	const result = grade([
		{ ...check, points: 94, share: 1 },
		{ ...check, label: '100 W output', points: 6, share: 0, required: true, status: 'failed' }
	]);

	expect(result).toMatchObject({ functional: 'failed', score: 94, blockers: [] });
	expect(result.missed[0]?.label).toBe('100 W output');
});

test('the most severe finding controls the limit regardless of order', () => {
	const failure = { ...check, status: 'failed', points: 5, share: 0 } as const;

	const checks: Check[] = [
		{ ...check, points: 90, share: 1 },
		{ ...failure, severity: 'major' },
		{ ...failure, severity: 'catastrophic' }
	];

	for (const order of [checks, checks.toReversed()]) {
		const result = grade(order);
		expect(result.limit).toBe(LIMITS.catastrophic);
		expect(result.score).toBe(0);
		expect(result.blockers).toHaveLength(2);
	}
});

test('a blocker sets a minimum loss, not a second charge for points already lost', () => {
	const failed = { ...check, status: 'failed', severity: 'fundamental', share: 0 } as const;

	const capped = (points: number) =>
		grade([
			{ ...failed, points: 100 - points },
			{ ...check, label: 'Other work', points, share: 1 }
		]).score;

	expect(capped(96)).toBe(30);
	expect(capped(12)).toBe(12);
});

test('reject incomplete point budgets and invalid shares before ranking', () => {
	expect(() => grade([check])).toThrow('Expected 100');
	expect(() => grade([{ ...check, points: 100, status: 'unverified' }])).toThrow('Task');

	for (const share of [-0.1, 1.1, NaN]) {
		expect(() => grade([{ ...check, points: 100, share }])).toThrow('Task');
	}
});
