import type { Board } from '../../board.ts';
import {
	boardSize,
	connectorsAtEdge,
	connectorsMate,
	counted,
	diodesFaceRightWay,
	directRoutes,
	gates,
	falloff,
	noShorts,
	noUnconnected,
	powerTraces,
	requiredConnectorsMate,
	requiredFeatures,
	yes,
	type ConnectorReview
} from '../../checks.ts';
import { commonChecks, type CommonEvidence } from '../../common.ts';
import { round } from '../../geometry.ts';
import { RETURN_DETOUR_FULL_MM, RETURN_DETOUR_ZERO_MM, type NetReturn } from '../../return-path.ts';
import { grade, type Check, type Fatal, type Severity, type Status } from '../../rubric.ts';
import { POWER_PATH_AMPS, type Audit } from './audit.ts';
import { CIRCUIT_LABELS } from './circuit.ts';
import { FEATURE_LABELS, GATE_LABELS } from './qualification.ts';

// Battery current drawn by unswitched monitor dividers. A small LiPo loses roughly 50 µA to its own
// self-discharge, so a monitor drawing that much halves the time it holds its charge.
export const DRAIN_FULL_UA = 5;
export const DRAIN_ZERO_UA = 50;

// Adafruit's Feather RP2350 fits all of the brief but Wi-Fi and microSD. Board size earns full
// points at its area, falling to none at ZERO_SIZE_FACTOR times it.
export const FEATHER_MM = { width: 50.8, height: 22.8 };
export const ZERO_SIZE_FACTOR = 5;

export const GROUNDED_SHARE = 0.9;

const GROUNDED_BUSES = [
	['usb', 'USB'],
	['qspi', 'QSPI'],
	['microSd', 'microSD']
] as const;

type Copper = {
	tracks: number;
	vias: number;
	zoneFills: readonly string[];
	pads: readonly string[];
};

type ThermalPad = { ref: string; vias: number; minVias: number; share: number };

export type Evidence = CommonEvidence & {
	features: Record<string, { status: string }>;
	gates: Record<string, { status: Status; reason: string }>;
	design: {
		decoupling: { pinsWithin: number; powerPins: number; maxMm: number };
		usb: { dPlusNets: readonly string[]; dMinusNets: readonly string[]; esd: readonly string[] };
		battery: {
			dividers: ReadonlyArray<{ microampsAtFullCharge: number; switchedBy: string | null }>;
		};
		antennaKeepout: { keepouts: ReadonlyArray<{ copperInside: Copper }> };
	};
	layout: {
		thermal: { pads: ReadonlyArray<ThermalPad> };
		silkscreen: { texts: number; textsBelowMin: number; minTextHeightMm: number };
	};
	boardSizeMm: { width: number; height: number };
};

const isEmpty = ({ tracks, vias, zoneFills, pads }: Copper) =>
	!tracks && !vias && !zoneFills.length && !pads.length;

// A net earns its share of length over ground, full at GROUNDED_SHARE, cut by the longest detour its return
// current takes, so one gap counts however much of the net is over ground.
const returnShare = ({ mm, referencedMm, detour }: NetReturn) =>
	Math.min(1, referencedMm / mm / GROUNDED_SHARE) *
	falloff(detour?.mm ?? 0, RETURN_DETOUR_FULL_MM, RETURN_DETOUR_ZERO_MM);

const longestDetour = (nets: ReadonlyArray<NetReturn>) =>
	nets
		.flatMap(({ net, detour }) => (detour ? [{ net, ...detour }] : []))
		.reduce<(NonNullable<NetReturn['detour']> & { net: string }) | null>(
			(most, next) => (next.mm > (most?.mm ?? 0) ? next : most),
			null
		);

// Each bus's return-path measurements and share, as the rubric scores them. A bus without nets earns nothing.
export const busReturns = (returnPaths: Audit['returnPaths']) =>
	GROUNDED_BUSES.map(([bus, label]) => {
		const nets = returnPaths[bus];
		const sum = (key: 'mm' | 'referencedMm') => nets.reduce((total, net) => total + net[key], 0);

		return {
			label,
			nets,
			mm: sum('mm'),
			referencedMm: sum('referencedMm'),
			longest: longestDetour(nets),
			share: nets.length
				? nets.reduce((total, net) => total + returnShare(net), 0) / nets.length
				: 0
		};
	});

// Part recognition gates qualification. Credit comes from its circuit, not a BOM match.
type Weight = [points: number, severity?: Severity];

const CIRCUIT = new Map<string, Weight>(
	Object.entries({
		usbPower: [2, 'major'],
		usbCc: [2, 'major'],
		usbData: [2, 'major'],
		isolation: [2, 'catastrophic'],
		supplies: [3, 'fundamental'],
		coreRegulator: [3, 'fundamental'],
		boot: [2, 'fundamental'],
		flash: [3, 'fundamental'],
		psram: [2, 'major'],
		battery: [3, 'major'],
		regulator: [3, 'fundamental'],
		charger: [2, 'major'],
		wifiBle: [3, 'major'],
		microSd: [2.5, 'major'],
		batteryMonitoring: [2, 'major'],
		qwiic: [1, 'major'],
		rgbLed: [1]
	} satisfies Record<keyof Audit['circuit'], Weight>)
);

const GATE_WEIGHTS = new Map<string, Weight>([
	[GATE_LABELS.get('crystal')!, [2, 'fundamental']],
	[GATE_LABELS.get('buttons')!, [1]],
	[GATE_LABELS.get('powerPath')!, [3]]
]);

function scored({ label, status, detail }: Fatal, points: number, severity?: Severity): Check {
	const check: Check = { label, points, status, ...yes(status === 'passed', detail) };

	if (severity) check.severity = severity;

	return check;
}

export function rubric(evidence: Evidence, audit: Audit, review: ConnectorReview, board: Board) {
	const { design, layout, drc } = evidence;
	const { usb, decoupling } = design;
	const { keepouts } = design.antennaKeepout;
	const keepoutClear = keepouts.every((keepout) => isEmpty(keepout.copperInside));

	const buses = busReturns(audit.returnPaths);
	const longest = longestDetour(buses.flatMap((bus) => bus.nets));
	const costlyDetour = longest && longest.mm > RETURN_DETOUR_FULL_MM ? longest : null;

	const drainMicroamps = design.battery.dividers
		.filter((divider) => !divider.switchedBy)
		.reduce((total, divider) => total + divider.microampsAtFullCharge, 0);

	const seriesResistors = [usb.dPlusNets, usb.dMinusNets].filter((nets) => nets.length > 1).length;

	const { pads } = layout.thermal;
	const shortPads = pads.filter((pad) => pad.share < 1);

	const wiring = Object.entries(audit.circuit).map(([name, { status, detail }]) => ({
		check: { label: CIRCUIT_LABELS.get(name) ?? name, status, detail: detail || status },
		weight: CIRCUIT.get(name)!
	}));

	const gateChecks = gates(evidence.gates, GATE_LABELS);
	const diodes = diodesFaceRightWay(audit.reversedDiodes);
	const mating = requiredConnectorsMate(review, audit.connectors);

	const fatal = [
		requiredFeatures(evidence.features, FEATURE_LABELS),
		...gateChecks,
		...wiring.map(({ check }) => check),
		diodes,
		noShorts(drc),
		noUnconnected(drc),
		mating
	];

	const checks: Check[] = [
		...gateChecks.map((check) => scored(check, ...GATE_WEIGHTS.get(check.label)!)),
		...wiring.map(({ check, weight }) => scored(check, ...weight)),
		scored(diodes, 2),
		scored(mating, 3, 'major'),
		{
			label: `RP2350 power pins decoupled within ${decoupling.maxMm} mm`,
			points: 3,
			...counted(decoupling.pinsWithin, decoupling.powerPins, 'pins')
		},
		{
			label: 'Local bypass capacitors for flash, PSRAM, microSD and radio',
			points: 2.5,
			// Use the same close-placement target as the MCU, fading to zero at twice that distance.
			share: audit.bypass.length
				? audit.bypass.reduce(
						(sum, { mm }) =>
							sum + (mm === null ? 0 : falloff(mm, decoupling.maxMm, 2 * decoupling.maxMm)),
						0
					) / audit.bypass.length
				: 0,
			detail: audit.bypass
				.map(({ pin, mm }) => `${pin} ${mm === null ? 'no bypass' : `${round(mm, 1)} mm`}`)
				.join(', ')
		},
		{
			...powerTraces('Charger output and battery traces', POWER_PATH_AMPS, audit.powerPaths),
			points: 2
		},
		{
			label: 'USB ESD protection',
			points: 1,
			...yes(usb.esd.length > 0, usb.esd.length ? usb.esd.join(', ') : 'none on D+ and D−')
		},
		{
			label: 'Battery monitor drain',
			points: 0.5,
			...(audit.circuit.batteryMonitoring.status === 'passed' && design.battery.dividers.length
				? {
						share: falloff(drainMicroamps, DRAIN_FULL_UA, DRAIN_ZERO_UA),
						detail: `${round(drainMicroamps, 1)} µA unswitched`
					}
				: yes(false, 'no verified battery divider'))
		},
		{ ...directRoutes('USB, QSPI and crystal', audit.routes), points: 3 },
		{
			label: 'USB, QSPI and microSD return paths',
			points: 3,
			share: buses.reduce((total, bus) => total + bus.share, 0) / buses.length,
			detail: [
				buses.map((bus) => `${bus.label} ${Math.round(bus.share * 100)}%`).join(', '),
				...(costlyDetour
					? [
							`${costlyDetour.net} ${Number.isFinite(costlyDetour.mm) ? `${costlyDetour.mm} mm detour` : 'no ground path'} at ${costlyDetour.at.x}, ${costlyDetour.at.y}`
						]
					: [])
			].join('; ')
		},
		{
			label: 'Antenna keepout free of copper',
			points: 1,
			...(keepouts.length
				? yes(keepoutClear, keepoutClear ? 'no copper inside' : 'copper inside')
				: yes(false, 'no keepout'))
		},
		{ label: 'USB series resistors', points: 0.5, ...counted(seriesResistors, 2, 'lines') },
		{
			label: 'Exposed pads with enough vias to a plane',
			points: 2,
			share: pads.length ? pads.reduce((total, pad) => total + pad.share, 0) / pads.length : 0,
			detail: shortPads.length
				? shortPads.map((pad) => `${pad.ref} ${pad.vias} of ${pad.minVias} vias`).join(', ')
				: `${pads.length} of ${pads.length} pads`
		},
		{ ...connectorsMate(review), points: 0.5 },
		{ ...boardSize(evidence.boardSizeMm, FEATHER_MM, ZERO_SIZE_FACTOR), points: 0.5 },
		{
			...connectorsAtEdge('USB-C, microSD, Qwiic and battery connectors', audit.connectors),
			points: 1
		},
		...commonChecks(evidence, board)
	];

	return grade(checks, fatal);
}
