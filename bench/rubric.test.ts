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
	// Partial task, no shorts, clean DRC and three of four deliverables.
	expect(unfinishedBoard().rawScore).toBe(35 + 4 + 2 + 0.375);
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
		expect(result.score).toBe(9);
		expect(result.blockers).toHaveLength(2);
	}
});

test('reject incomplete point budgets and invalid shares before ranking', () => {
	expect(() => grade([check])).toThrow('Expected 100');

	for (const share of [-0.1, 1.1, NaN]) {
		expect(() => grade([{ ...check, points: 100, share }])).toThrow('Task');
	}
});
