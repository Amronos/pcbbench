import { expect, test } from 'bun:test';
import { DETOUR_ZERO_MM, RISE_ZERO_C } from '../../audit.ts';
import { parseBoard } from '../../board.ts';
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
	needsFixes: { fabNotes: [], bomLines: { total: 40, needingFixes: [] } },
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

const board = parseBoard(`(kicad_pcb
	(footprint "MCU" (layer "F.Cu") (at 0 0) (property "Reference" "U1"))
	(gr_text "USB" (layer "F.SilkS") (effects (font (size 1 1))))
)`);

test('a board passing every check scores 100', () => {
	expect(rubric(clean, cleanAudit, reviewed, board).score).toBe(100);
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

	expect(rubric(clean, { ...cleanAudit, returnPaths }, reviewed, board).score).toBeCloseTo(
		100 - 3 * ((0.25 + 0.25 + 1) / 3)
	);
});

test('power points reach zero at the threshold', () => {
	const atRise = (riseC: number) => {
		const powerPaths = cleanAudit.powerPaths.map((path) => ({
			...path,
			hottest: { riseC, track: undefined }
		}));

		return rubric(clean, { ...cleanAudit, powerPaths }, reviewed, board);
	};

	expect(atRise(RISE_ZERO_C).score).toBe(98);
});

test('exposed pads earn points for each via they have', () => {
	const thermal = {
		pads: [
			{ ref: 'U1', vias: 9, minVias: 9, share: 1 },
			{ ref: 'U2', vias: 4, minVias: 8, share: 0.5 }
		]
	};

	expect(
		rubric({ ...clean, layout: { ...clean.layout, thermal } }, cleanAudit, reviewed, board).score
	).toBe(99.5);
});

test('DRC points fall with the error count, and a copper defect loses them all', () => {
	const withDrc = (byType: Record<string, number>) => {
		const errors = Object.values(byType).reduce((total, count) => total + count, 0);

		return rubric({ ...clean, drc: { ...clean.drc, errors, byType } }, cleanAudit, reviewed, board);
	};

	expect(withDrc({ connection_width: DRC_ZERO_ERRORS / 2 }).score).toBe(97.5);
	expect(withDrc({ shorting_items: 1 }).score).toBe(95);
});

test('route points fall with the total length beyond the allowance', () => {
	const routes = [
		{ ...route, routedMm: route.allowedMm + DETOUR_ZERO_MM / 4 },
		{ ...route, routedMm: route.allowedMm + DETOUR_ZERO_MM / 4 }
	];

	expect(rubric(clean, { ...cleanAudit, routes }, reviewed, board).score).toBe(98.5);
});

test('a blocked connector loses the mating points', () => {
	const blocked = { blocked: [{ ref: 'J3', reason: 'faces inward' }] };

	expect(rubric(clean, cleanAudit, blocked, board)).toMatchObject({
		score: 99.5,
		status: 'passed'
	});
});

test('reversed diodes, blocked required connectors and shorts disqualify without a veto', () => {
	const reversedDiodes = [{ ref: 'D1', mpn: 'SMF5.0A', anode: 'VBUS' }];
	const usbBlocked = { blocked: [{ ref: 'J1', reason: 'faces inward' }] };

	const drc = {
		...clean.drc,
		errors: 1,
		byType: { tracks_crossing: 1 },
		shorts: [['GND', 'VBUS']]
	};

	expect(rubric(clean, { ...cleanAudit, reversedDiodes }, reviewed, board)).toMatchObject({
		score: 98,
		status: 'failed'
	});
	expect(rubric(clean, cleanAudit, usbBlocked, board)).toMatchObject({
		score: 96.5,
		status: 'failed'
	});
	expect(rubric({ ...clean, drc }, cleanAudit, reviewed, board)).toMatchObject({
		score: 87,
		status: 'failed'
	});
});

test.each([...CIRCUIT_LABELS.keys()])('%s wiring is a fatal check', (name) => {
	const score = (status: Finding['status']) => {
		const circuit = { ...cleanAudit.circuit, [name]: { status, detail: name } };

		return rubric(clean, { ...cleanAudit, circuit }, reviewed, board);
	};

	const failed = score('failed');
	expect(failed.status).toBe('failed');
	expect(failed.score).toBeGreaterThan(0);
	expect(failed.score).toBeLessThan(100);
	expect(score('unverified')).toMatchObject({ status: 'unverified', score: failed.score });
});

test('unverified features and gates lose their own points independently', () => {
	const features = { ...clean.features, psram: { status: 'needsReview' } };
	const crystal = { status: 'unverified', reason: 'Unknown crystal' } as const;
	const gates = { ...clean.gates, crystal };

	expect(rubric({ ...clean, features }, cleanAudit, reviewed, board).score).toBe(99.5);
	expect(rubric({ ...clean, features, gates }, cleanAudit, reviewed, board)).toMatchObject({
		score: 97.5,
		status: 'unverified'
	});
});
