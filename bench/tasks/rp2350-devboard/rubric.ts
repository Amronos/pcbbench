import {
	bomLinesOrderable,
	boardSize,
	connectorsAtEdge,
	connectorsMate,
	counted,
	deliverables,
	diodesFaceRightWay,
	directRoutes,
	fabNotesOrderable,
	gates,
	gerbersMatch,
	models3d,
	drcErrors,
	falloff,
	noShorts,
	noUnconnected,
	placementMatches,
	powerTraces,
	requiredConnectorsMate,
	requiredFeatures,
	schematicErc,
	silkscreenText,
	supplierNumbers,
	yes,
	type ConnectorReview
} from '../../checks.ts';
import { round } from '../../geometry.ts';
import { RETURN_DETOUR_FULL_MM, RETURN_DETOUR_ZERO_MM, type NetReturn } from '../../return-path.ts';
import { grade, type Check, type Fatal, type Status } from '../../rubric.ts';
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

const GROUNDED_SHARE = 0.9;

// A confirmed miswiring here stops the RP2350 from powering up or booting, so it fails a fatal check.
// An unverified one doesn't, since the audit can't follow every valid design.
const BOOT_WIRING = new Set(['usbPower', 'supplies', 'coreRegulator', 'flash']);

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

export type Evidence = {
	features: Record<string, { status: string }>;
	gates: Record<string, { status: Status; reason: string }>;
	erc: { errors: number };
	drc: {
		errors: number;
		unconnectedItems: number;
		byType: Record<string, number>;
		shorts: ReadonlyArray<ReadonlyArray<string>>;
	};
	needsFixes: {
		fabNotes: readonly string[];
		bomLines: { total: number; needingFixes: readonly string[] };
	};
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
	fab: { layersDiffering: readonly string[]; layersMissing: readonly string[] };
	placement: Record<string, readonly unknown[]>;
	deliverables: Record<string, boolean>;
	suppliers: { lines: number; linesWithValidNumber: number };
	boardSizeMm: { width: number; height: number };
	missing3dModels: { count: number };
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

export function rubric(evidence: Evidence, audit: Audit, review: ConnectorReview) {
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

	const circuit = Object.entries(audit.circuit).map(([name, finding]) => ({
		name,
		label: CIRCUIT_LABELS.get(name) ?? name,
		...finding
	}));

	const verified = circuit.filter((check) => check.status === 'passed');
	const miswired = circuit.filter((check) => check.status === 'failed');
	const unverified = circuit.filter((check) => check.status === 'unverified');
	const bootMiswired = miswired.filter((check) => BOOT_WIRING.has(check.name));

	const fatal = [
		requiredFeatures(evidence.features, FEATURE_LABELS),
		...gates(evidence.gates, GATE_LABELS),
		{
			label: 'No confirmed power or boot miswiring',
			status: bootMiswired.length ? 'failed' : 'passed',
			detail:
				bootMiswired.map((check) => `${check.label}: ${check.detail}`).join('; ') ||
				'None confirmed in USB-C power, RP2350 supplies, core regulator or QSPI flash'
		} satisfies Fatal,
		diodesFaceRightWay(audit.reversedDiodes),
		noShorts(drc),
		noUnconnected(drc),
		requiredConnectorsMate(review, audit.connectors)
	];

	const checks: Check[] = [
		{ ...drcErrors(drc), points: 12 },
		{
			label: 'Circuit wiring',
			points: 10,
			...counted(verified.length, circuit.length, 'checks'),
			detail:
				[
					...miswired.map((check) => `${check.label}: ${check.detail}`),
					...(unverified.length
						? [`unverified, no points: ${unverified.map((check) => check.label).join(', ')}`]
						: [])
				].join('; ') || `${circuit.length} of ${circuit.length} checks verified`
		},
		{
			label: `RP2350 power pins decoupled within ${decoupling.maxMm} mm`,
			points: 10,
			...counted(decoupling.pinsWithin, decoupling.powerPins, 'pins')
		},
		{
			...powerTraces('Charger output and battery traces', POWER_PATH_AMPS, audit.powerPaths),
			points: 9
		},
		{
			label: 'Exposed pads with enough vias to a plane',
			points: 7,
			share: pads.length ? pads.reduce((total, pad) => total + pad.share, 0) / pads.length : 0,
			detail: shortPads.length
				? shortPads.map((pad) => `${pad.ref} ${pad.vias} of ${pad.minVias} vias`).join(', ')
				: `${pads.length} of ${pads.length} pads`
		},
		{
			label: 'USB ESD protection',
			points: 6,
			...yes(usb.esd.length > 0, usb.esd.length ? usb.esd.join(', ') : 'none on D+ and D−')
		},
		{ ...directRoutes('USB, QSPI and crystal', audit.routes), points: 8 },
		{
			label: 'USB, QSPI and microSD return paths',
			points: 6,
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
			points: 5,
			...(keepouts.length
				? yes(keepoutClear, keepoutClear ? 'no copper inside' : 'copper inside')
				: yes(false, 'no keepout'))
		},
		{ ...connectorsMate(review), points: 5 },
		{ ...gerbersMatch(evidence.fab), points: 3 },
		{ ...bomLinesOrderable(evidence.needsFixes.bomLines), points: 3 },
		{
			label: 'Battery monitor drain',
			points: 2,
			share: falloff(drainMicroamps, DRAIN_FULL_UA, DRAIN_ZERO_UA),
			detail: `${round(drainMicroamps, 1)} µA unswitched`
		},
		{ ...boardSize(evidence.boardSizeMm, FEATHER_MM, ZERO_SIZE_FACTOR), points: 2 },
		{ ...fabNotesOrderable(evidence.needsFixes.fabNotes), points: 2 },
		{ ...deliverables(evidence.deliverables), points: 2 },
		{ ...placementMatches(evidence.placement), points: 2 },
		{ ...models3d(audit.parts, evidence.missing3dModels.count), points: 1 },
		{ ...silkscreenText(layout.silkscreen), points: 1 },
		{ ...supplierNumbers(evidence.suppliers), points: 1 },
		{
			...connectorsAtEdge('USB-C, microSD, Qwiic and battery connectors', audit.connectors),
			points: 1
		},
		{ label: 'USB series resistors', points: 1, ...counted(seriesResistors, 2, 'lines') },
		{ ...schematicErc(evidence.erc), points: 1 }
	];

	return grade(checks, fatal);
}
