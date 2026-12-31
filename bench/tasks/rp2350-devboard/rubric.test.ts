import { expect, test } from 'bun:test';
import { DETOUR_ZERO_MM, RISE_ZERO_C } from '../../audit.ts';
import { parseBoard } from '../../board.ts';
import { DRC_ZERO_ERRORS } from '../../checks.ts';
import { commonChecks } from '../../common.ts';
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
	drc: { errors: 0, unconnectedItems: 0, byType: {}, shorts: [], schematicParityIssues: 0 },
	needsFixes: {
		fabNotes: [],
		bomLines: { total: 40, needingFixes: [], required: 40, missing: [] }
	},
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
	parts: { lines: 40, active: 40 },
	boardSizeMm: { width: 50, height: 20 },
	missing3dModels: { count: 0 }
};

const route = { net: 'D', routedMm: 10, directMm: 9, allowedMm: 18.5 };

const ok: Finding = { status: 'passed', detail: '' };

const net = { net: 'D', mm: 10, referencedMm: 10, detour: null };

const cleanAudit: Audit = {
	parts: 40,
	bypass: [{ pin: 'U2.8', mm: 2 }],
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
		boot: ok,
		battery: ok,
		regulator: ok,
		isolation: ok,
		supplies: ok,
		coreRegulator: ok,
		flash: ok,
		psram: ok,
		charger: ok,
		microSd: ok,
		wifiBle: ok,
		batteryMonitoring: ok,
		qwiic: ok,
		rgbLed: ok
	}
};

const reviewed = { blocked: [] };

const board = parseBoard(`(kicad_pcb
	(footprint "MCU" (layer "F.Cu") (at 0 0) (property "Reference" "U1"))
	(gr_text "USB" (layer "F.SilkS") (effects (font (size 1 1))))
)`);

// The synthetic board has no copper for the shared EMC checks.
const baseline = rubric(clean, cleanAudit, reviewed, board);
const full = baseline.rawScore;

test('70 task points plus 30 shared points including EMC', () => {
	const common = commonChecks(clean, board);
	expect(common.reduce((sum, c) => sum + c.points, 0)).toBe(30);
	expect(full - common.reduce((sum, c) => sum + c.points * c.share, 0)).toBe(70);
	expect(baseline.limit).toBe(100);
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
		full - 3 * ((0.25 + 0.25 + 1) / 3)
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

	expect(atRise(RISE_ZERO_C).score).toBe(full - 2);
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
	).toBe(full - 0.5);
});

test('DRC points fall with the error count, and a copper defect loses them all', () => {
	const withDrc = (byType: Record<string, number>) => {
		const errors = Object.values(byType).reduce((total, count) => total + count, 0);

		return rubric({ ...clean, drc: { ...clean.drc, errors, byType } }, cleanAudit, reviewed, board);
	};

	expect(withDrc({ connection_width: DRC_ZERO_ERRORS / 2 }).score).toBe(full - 1);
	expect(withDrc({ shorting_items: 1 }).score).toBe(full - 2);
});

test('route points fall with the total length beyond the allowance', () => {
	const routes = [
		{ ...route, routedMm: route.allowedMm + DETOUR_ZERO_MM / 4 },
		{ ...route, routedMm: route.allowedMm + DETOUR_ZERO_MM / 4 }
	];

	expect(rubric(clean, { ...cleanAudit, routes }, reviewed, board).score).toBe(full - 1.5);
});

test('a blocked connector loses the mating points', () => {
	const blocked = { blocked: [{ ref: 'J3', reason: 'faces inward' }] };

	expect(rubric(clean, cleanAudit, blocked, board)).toMatchObject({
		score: full - 0.5,
		status: 'passed'
	});
});

test('qualification is separate from the functional impact of connector and supply faults', () => {
	const reversedDiodes = [{ ref: 'D1', mpn: 'SMF5.0A', anode: 'VBUS' }];
	const usbBlocked = { blocked: [{ ref: 'J1', reason: 'faces inward' }] };

	const drc = {
		...clean.drc,
		errors: 1,
		byType: { tracks_crossing: 1 },
		shorts: [['GND', 'VBUS']]
	};

	expect(rubric(clean, { ...cleanAudit, reversedDiodes }, reviewed, board)).toMatchObject({
		score: full - 2,
		status: 'failed'
	});
	expect(rubric(clean, cleanAudit, usbBlocked, board)).toMatchObject({
		rawScore: full - 3.5,
		limit: 70,
		status: 'failed'
	});
	expect(rubric({ ...clean, drc }, cleanAudit, reviewed, board)).toMatchObject({
		limit: 10,
		status: 'failed'
	});
});

test('a failed reference clock limits operation, an unknown oscillator does not', () => {
	const clock = (status: Finding['status']) => {
		const gates = { ...clean.gates, crystal: { status, reason: 'XIN test' } };

		return rubric({ ...clean, gates }, cleanAudit, reviewed, board);
	};

	expect(clock('failed')).toMatchObject({ limit: 35, functional: 'failed' });
	expect(clock('unverified')).toMatchObject({ limit: 100, functional: 'unverified', blockers: [] });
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
	expect(score('unverified')).toMatchObject({
		status: 'unverified',
		score: failed.rawScore,
		limit: 100,
		blockers: []
	});
});

test.each([
	['isolation', 10],
	['boot', 35],
	['regulator', 35],
	['battery', 70],
	['wifiBle', 70],
	['rgbLed', 100]
] as const)('%s confirmed fault has limit %i', (name, limit) => {
	const circuit = { ...cleanAudit.circuit, [name]: { status: 'failed', detail: 'injected' } };
	const result = rubric(clean, { ...cleanAudit, circuit }, reviewed, board);

	expect(result.limit).toBe(limit);
	expect(result.score).toBeCloseTo((result.rawScore * limit) / 100);
	expect(result.functional).toBe(name === 'rgbLed' ? 'passed' : 'failed');
});

test('part recognition gates qualification but does not earn wiring credit', () => {
	const features = { ...clean.features, psram: { status: 'needsReview' } };
	const crystal = { status: 'unverified', reason: 'Unknown crystal' } as const;
	const gates = { ...clean.gates, crystal };

	expect(rubric({ ...clean, features }, cleanAudit, reviewed, board)).toMatchObject({
		score: full,
		status: 'unverified'
	});
	expect(rubric({ ...clean, features, gates }, cleanAudit, reviewed, board)).toMatchObject({
		score: full - 2,
		status: 'unverified'
	});
});

test('a missing bypass and a distant bypass lose placement credit without blocking qualification', () => {
	const bypass = [
		{ pin: 'U2.8', mm: null },
		{ pin: 'J3.4', mm: 12 },
		{ pin: 'U7.1', mm: 2 },
		{ pin: 'U3.8', mm: 5.55 }
	];

	expect(rubric(clean, { ...cleanAudit, bypass }, reviewed, board)).toMatchObject({
		score: full - 1.5625,
		status: 'passed'
	});
});

test.each([
	['wifiBle', 3],
	['microSd', 2.5],
	['batteryMonitoring', 2.5]
] as const)('%s cannot earn points from presence alone', (name, loss) => {
	const circuit = { ...cleanAudit.circuit, [name]: { status: 'failed', detail: 'open' } };

	expect(rubric(clean, { ...cleanAudit, circuit }, reviewed, board)).toMatchObject({
		rawScore: full - loss,
		limit: 70,
		status: 'failed'
	});
});
