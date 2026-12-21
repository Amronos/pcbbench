import { expect, test } from 'bun:test';
import { CATEGORIES } from '../../rubric.ts';
import { FEATURE_LABELS, GATE_LABELS } from './qualification.ts';
import { rubric, type Evidence } from './rubric.ts';

const bus = { mm: 10, groundedMm: 10 };

const clean: Evidence = {
	features: Object.fromEntries(
		[...FEATURE_LABELS.keys()].map((name) => [name, { status: 'found' }])
	),
	gates: Object.fromEntries([...GATE_LABELS.keys()].map((name) => [name, { pass: true }])),
	erc: { errors: 0 },
	drc: { errors: 0, unconnectedItems: 0 },
	needsFixes: { fabNotes: [], board: [], assembly: [], bomLines: { total: 40, needingFixes: [] } },
	design: {
		decoupling: { pinsWithin: 14, powerPins: 14, maxMm: 3.2 },
		usb: { dPlusNets: ['DP', 'DP_MCU'], dMinusNets: ['DM', 'DM_MCU'], esd: ['U1'] },
		battery: { dividers: [{ microampsAtFullCharge: 21, switchedBy: 'Q1' }] },
		antennaKeepout: {
			keepouts: [{ copperInside: { tracks: 0, vias: 0, zoneFills: [], pads: [] } }]
		}
	},
	layout: {
		thermal: { pads: [{ share: 1 }] },
		grounding: { usb: bus, qspi: bus, microSd: bus },
		silkscreen: { texts: 20, textsBelowMin: 0, minTextHeightMm: 0.8 }
	},
	fab: { layersDiffering: [], layersMissing: [] },
	placement: { wrongSide: [] },
	deliverables: { readme: true, schematic: true },
	suppliers: { lines: 40, linesWithValidNumber: 40 },
	score: { fractions: { models3d: 1 } }
};

test('a board passing every check earns each category in full', () => {
	const result = rubric(clean, []);

	expect(result.categories.map((category) => category.earned)).toEqual(
		CATEGORIES.map((category) => category.points)
	);
	expect(result).toMatchObject({ score: 100, status: 'final' });
});

test('only routed buses with enough ground coverage earn points', () => {
	const grounding = {
		usb: { mm: 10, groundedMm: 9 },
		qspi: { mm: 10, groundedMm: 8 },
		microSd: { mm: 0, groundedMm: 0 }
	};

	expect(rubric({ ...clean, layout: { ...clean.layout, grounding } }, []).score).toBe(96);
});

test('the lowest confirmed ceiling caps the score', () => {
	const needsFixes = {
		...clean.needsFixes,
		fabNotes: ['0.5 oz inner copper'],
		board: ['3 DRC errors']
	};

	const capped = rubric({ ...clean, needsFixes }, []);

	expect(capped).toMatchObject({ ceiling: 59, score: 59 });
});

test('AI findings leave the score pending until confirmed', () => {
	const flagged = rubric(clean, [
		{ severity: 'minor', issue: 'a' },
		{ severity: 'fatal', issue: 'b' }
	]);

	expect(flagged).toMatchObject({ score: 100, status: 'pending', scoreIfConfirmed: 39 });
	expect(flagged.flags).toHaveLength(1);
});
