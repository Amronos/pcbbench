import { expect, test } from 'bun:test';
import { CATEGORIES } from '../../rubric.ts';
import { RISE_CAP_C, type Audit } from './audit.ts';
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
	boardSizeMm: { width: 50, height: 20 },
	score: { fractions: { models3d: 1, boardSize: 1 } }
};

const route = { net: 'D', routedMm: 10, directMm: 9, vias: 0, direct: true };

const cleanAudit: Audit = {
	powerPaths: [
		{ path: 'battery', net: 'VBAT', to: 'J4', hottest: { riseC: 0, track: undefined } },
		{ path: 'charger output', net: 'VSYS', to: 'U3', hottest: { riseC: 0, track: undefined } }
	],
	routes: [route],
	connectors: [{ ref: 'J1', edgeMm: 0 }],
	reversedDiodes: []
};

test('a board passing every check earns each category in full', () => {
	const result = rubric(clean, cleanAudit, []);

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

	const result = rubric({ ...clean, layout: { ...clean.layout, grounding } }, cleanAudit, []);

	expect(result.score).toBeCloseTo(100 - 5 * (2 / 3));
});

test('the lowest confirmed ceiling caps the score', () => {
	const needsFixes = {
		...clean.needsFixes,
		fabNotes: ['0.5 oz inner copper'],
		board: ['3 DRC errors']
	};

	const capped = rubric({ ...clean, needsFixes }, cleanAudit, []);

	expect(capped).toMatchObject({ ceiling: 59, score: 59 });
});

test('power points reach zero at the threshold, but only a higher rise caps the score', () => {
	const atRise = (riseC: number) => {
		const powerPaths = cleanAudit.powerPaths.map((path) => ({
			...path,
			hottest: { riseC, track: undefined }
		}));

		return rubric(clean, { ...cleanAudit, powerPaths }, []);
	};

	expect(atRise(RISE_CAP_C)).toMatchObject({ earned: 96, score: 96 });
	expect(atRise(RISE_CAP_C + 1)).toMatchObject({ earned: 96, score: 59 });
});

test('a reversed diode across a supply caps the board as nonfunctional', () => {
	const reversedDiodes = [{ ref: 'D1', mpn: 'SMF5.0A', anode: 'VBUS' }];

	expect(rubric(clean, { ...cleanAudit, reversedDiodes }, [])).toMatchObject({ ceiling: 39 });
});

test('AI findings stay pending unless a check measures them', () => {
	const finding = { area: 'routing', refs: [], nets: [] } as const;

	const flagged = rubric(clean, cleanAudit, [
		{ ...finding, severity: 'minor', issue: 'a' },
		{ ...finding, severity: 'fatal', issue: 'b' },
		{ ...finding, severity: 'major', issue: 'c', nets: ['/VSYS'] }
	]);

	expect(flagged).toMatchObject({ score: 100, status: 'pending', scoreIfConfirmed: 39 });
	expect(flagged.flags).toHaveLength(1);
	expect(flagged.measured).toMatchObject([{ issue: 'c' }]);
});
