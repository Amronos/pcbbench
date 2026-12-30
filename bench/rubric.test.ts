import { expect, test } from 'bun:test';
import { parseBoard } from './board.ts';
import { commonChecks } from './common.ts';
import { grade } from './rubric.ts';

const check = { label: 'Task', points: 60, share: 0.5, detail: 'Partial' };

test('an unfinished board retains measured credit without earning manufacturing points', () => {
	const evidence = {
		drc: {
			errors: 0,
			unconnectedItems: 418,
			byType: { silk_overlap: 2, track_dangling: 1 },
			shorts: []
		},
		erc: { errors: 6 },
		missing3dModels: { count: 0 },
		deliverables: { readme: true, schematic: true, projectFile: true, fabFolder: false }
	};

	const checks = commonChecks(evidence, parseBoard('(kicad_pcb)'));

	// Partial task, no shorts, clean DRC and three of four deliverables.
	expect(grade([check, ...checks]).score).toBe(30 + 8 + 5 + 0.75);
});

test('reject incomplete point budgets and invalid shares before ranking', () => {
	expect(() => grade([check])).toThrow('Expected 100');

	for (const share of [-0.1, 1.1, NaN]) {
		expect(() => grade([{ ...check, points: 100, share }])).toThrow('Task');
	}
});
