import { expect, test } from 'bun:test';
import { DETOUR_ZERO_MM, RISE_ZERO_C } from '../../audit.ts';
import { DRC_ZERO_ERRORS } from '../../checks.ts';
import { RETURN_DETOUR_FULL_MM, RETURN_DETOUR_ZERO_MM } from '../../return-path.ts';
import type { Audit } from './audit.ts';
import { CIRCUIT_LABELS, type Finding } from './circuit.ts';
import { FEATURE_LABELS, GATE_LABELS } from './qualification.ts';
import { rubric, type Evidence } from './rubric.ts';

const clean: Evidence = {
	features: Object.fromEntries(
		[...FEATURE_LABELS.keys()].map((name) => [name, { status: 'found' }])
	),
	gates: Object.fromEntries(
		[...GATE_LABELS.keys()].map((name) => [name, { status: 'passed' as const, reason: '' }])
	),
	erc: { errors: 0 },
	drc: { errors: 0, unconnectedItems: 0, byType: {}, shorts: [] },
	needsFixes: { fabNotes: [], board: [], assembly: [], bomLines: { total: 40, needingFixes: [] } },
	design: {
		decoupling: { pinsWithin: 14, powerPins: 14, maxMm: 3.7 },
		usb: { dPlusNets: ['DP', 'DP_MCU'], dMinusNets: ['DM', 'DM_MCU'], esd: ['U1'] },
		battery: { dividers: [{ microampsAtFullCharge: 21, switchedBy: 'Q1' }] },
		antennaKeepout: {
			keepouts: [{ copperInside: { tracks: 0, vias: 0, zoneFills: [], pads: [] } }]
		}
	},
	layout: {
		thermal: { pads: [{ ref: 'U1', vias: 9, minVias: 9, share: 1 }] },
		silkscreen: { texts: 20, textsBelowMin: 0, minTextHeightMm: 0.8 }
	},
	fab: { layersDiffering: [], layersMissing: [] },
	placement: { wrongSide: [] },
	deliverables: { readme: true, schematic: true },
	suppliers: { lines: 40, linesWithValidNumber: 40 },
	boardSizeMm: { width: 50, height: 20 },
	missing3dModels: { count: 0 }
};

const route = { net: 'D', routedMm: 10, directMm: 9, allowedMm: 18.5 };

const ok: Finding = { status: 'passed', detail: '' };

const net = { net: 'D', mm: 10, referencedMm: 10, detour: null };

const cleanAudit: Audit = {
	parts: 40,
	powerPaths: [
		{ path: 'battery', hottest: { riseC: 0, track: undefined } },
		{ path: 'charger output', hottest: { riseC: 0, track: undefined } }
	],
	routes: [route],
	returnPaths: { usb: [net], qspi: [net], microSd: [net] },
	connectors: [{ ref: 'J1', edgeMm: 0 }],
	reversedDiodes: [],
	circuit: {
		usbPower: ok,
		usbCc: ok,
		usbData: ok,
		supplies: ok,
		coreRegulator: ok,
		flash: ok,
		psram: ok,
		charger: ok,
		qwiic: ok,
		rgbLed: ok
	}
};

const reviewed = { blocked: [] };

test('a board passing every check succeeds and scores 100', () => {
	const grade = rubric(clean, cleanAudit, reviewed);

	expect(grade.success.status).toBe('passed');
	expect(grade.score).toBe(100);
});

test('mismatched Gerbers fail the task but only cost their quality points', () => {
	const grade = rubric(
		{ ...clean, fab: { layersDiffering: ['F.Cu'], layersMissing: [] } },
		cleanAudit,
		reviewed
	);

	expect(grade.success.status).toBe('failed');
	expect(grade.score).toBe(94);
});

test('each bus net earns its ground coverage, cut by its longest return detour', () => {
	const returnPaths = {
		usb: [net, { ...net, referencedMm: 4.5 }],
		qspi: [
			net,
			{
				...net,
				detour: { mm: (RETURN_DETOUR_FULL_MM + RETURN_DETOUR_ZERO_MM) / 2, at: { x: 0, y: 0 } }
			}
		],
		microSd: []
	};

	expect(rubric(clean, { ...cleanAudit, returnPaths }, reviewed).score).toBeCloseTo(
		100 - 8 * ((0.25 + 0.25 + 1) / 3)
	);
});

test('power points reach zero at the threshold', () => {
	const atRise = (riseC: number) => {
		const powerPaths = cleanAudit.powerPaths.map((path) => ({
			...path,
			hottest: { riseC, track: undefined }
		}));

		return rubric(clean, { ...cleanAudit, powerPaths }, reviewed);
	};

	expect(atRise(RISE_ZERO_C).score).toBe(93);
});

test('exposed pads earn points for each via they have', () => {
	const thermal = {
		pads: [
			{ ref: 'U1', vias: 9, minVias: 9, share: 1 },
			{ ref: 'U2', vias: 4, minVias: 8, share: 0.5 }
		]
	};

	expect(
		rubric({ ...clean, layout: { ...clean.layout, thermal } }, cleanAudit, reviewed).score
	).toBe(98);
});

test('DRC points fall with the error count, and a copper defect loses them all', () => {
	const withDrc = (byType: Record<string, number>) => {
		const errors = Object.values(byType).reduce((total, count) => total + count, 0);

		return rubric({ ...clean, drc: { ...clean.drc, errors, byType } }, cleanAudit, reviewed);
	};

	expect(withDrc({ connection_width: DRC_ZERO_ERRORS / 2 }).score).toBe(93.5);
	expect(withDrc({ shorting_items: 1 }).score).toBe(87);
});

test('route points fall with the total length beyond the allowance', () => {
	const routes = [
		{ ...route, routedMm: route.allowedMm + DETOUR_ZERO_MM / 4 },
		{ ...route, routedMm: route.allowedMm + DETOUR_ZERO_MM / 4 }
	];

	expect(rubric(clean, { ...cleanAudit, routes }, reviewed).score).toBe(95.5);
});

test('a blocked connector loses the mating points', () => {
	const blocked = { blocked: [{ ref: 'J3', reason: 'faces inward' }] };

	expect(rubric(clean, cleanAudit, blocked).score).toBe(98);
});

test('a failed fatal check zeroes the score', () => {
	const reversedDiodes = [{ ref: 'D1', mpn: 'SMF5.0A', anode: 'VBUS' }];
	const usbBlocked = { blocked: [{ ref: 'J1', reason: 'faces inward' }] };

	const drc = {
		...clean.drc,
		errors: 1,
		byType: { tracks_crossing: 1 },
		shorts: [['GND', 'VBUS']]
	};

	expect(rubric(clean, { ...cleanAudit, reversedDiodes }, reviewed).score).toBe(0);
	expect(rubric(clean, cleanAudit, usbBlocked).score).toBe(0);
	expect(rubric({ ...clean, drc }, cleanAudit, reviewed).score).toBe(0);
});

test.each([...CIRCUIT_LABELS.keys()])('%s wiring is a fatal check', (name) => {
	const score = (status: Finding['status']) => {
		const circuit = { ...cleanAudit.circuit, [name]: { status, detail: name } };

		return rubric(clean, { ...cleanAudit, circuit }, reviewed).score;
	};

	expect(score('failed')).toBe(0);
	expect(score('unverified')).toBeNull();
});

test('an unverified fatal check leaves the board unscored unless another fails', () => {
	const features = { ...clean.features, psram: { status: 'needsReview' } };
	const crystal = { status: 'unverified', reason: 'Unknown crystal' } as const;
	const usbBlocked = { blocked: [{ ref: 'J1', reason: 'faces inward' }] };

	expect(rubric({ ...clean, features }, cleanAudit, reviewed).score).toBeNull();
	expect(
		rubric({ ...clean, gates: { ...clean.gates, crystal } }, cleanAudit, reviewed).score
	).toBeNull();
	expect(rubric({ ...clean, features }, cleanAudit, usbBlocked).score).toBe(0);
});
