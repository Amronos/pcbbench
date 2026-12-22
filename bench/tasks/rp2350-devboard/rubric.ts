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
	noCopperChanges,
	noDrcErrors,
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
import { grade, type Check } from '../../rubric.ts';
import { POWER_PATH_AMPS, type Audit } from './audit.ts';
import { FEATURE_LABELS, GATE_LABELS } from './qualification.ts';

// Battery current drawn by unswitched monitor dividers.
const DRAIN_MAX_UA = 5;

// Adafruit's Feather RP2350 fits all of the brief but Wi-Fi and microSD. Board size earns full
// points at its area, falling to none at ZERO_SIZE_FACTOR times it.
export const FEATHER_MM = { width: 50.8, height: 22.8 };
export const ZERO_SIZE_FACTOR = 5;

const GROUNDED_SHARE = 0.9;

export const GROUNDED_BUSES = [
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

type Bus = { mm: number; groundedMm: number };

export type Evidence = {
	features: Record<string, { status: string }>;
	gates: Record<string, { pass: boolean }>;
	erc: { errors: number };
	drc: { errors: number; unconnectedItems: number };
	needsFixes: {
		fabNotes: readonly string[];
		bomLines: { total: number; needingFixes: readonly string[] };
	};
	fixes: ReadonlyArray<{ area: string; problem: string; refs?: string | null }>;
	design: {
		decoupling: { pinsWithin: number; powerPins: number; maxMm: number };
		usb: { dPlusNets: readonly string[]; dMinusNets: readonly string[]; esd: readonly string[] };
		battery: {
			dividers: ReadonlyArray<{ microampsAtFullCharge: number; switchedBy: string | null }>;
		};
		antennaKeepout: { keepouts: ReadonlyArray<{ copperInside: Copper }> };
	};
	layout: {
		thermal: { pads: ReadonlyArray<{ share: number }> };
		grounding: Record<(typeof GROUNDED_BUSES)[number][0], Bus>;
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

export function rubric(evidence: Evidence, audit: Audit, review: ConnectorReview) {
	const { design, layout, drc } = evidence;
	const { usb, decoupling } = design;
	const { keepouts } = design.antennaKeepout;
	const keepoutClear = keepouts.every((keepout) => isEmpty(keepout.copperInside));

	const groundedBuses = GROUNDED_BUSES.filter(([bus]) => {
		const { mm, groundedMm } = layout.grounding[bus];

		return mm > 0 && groundedMm >= GROUNDED_SHARE * mm;
	});

	const drainMicroamps = design.battery.dividers
		.filter((divider) => !divider.switchedBy)
		.reduce((total, divider) => total + divider.microampsAtFullCharge, 0);

	const seriesResistors = [usb.dPlusNets, usb.dMinusNets].filter((nets) => nets.length > 1).length;

	const fatal = [
		requiredFeatures(evidence.features, FEATURE_LABELS),
		...gates(evidence.gates, GATE_LABELS),
		diodesFaceRightWay(audit.reversedDiodes),
		noUnconnected(drc),
		requiredConnectorsMate(review, audit.connectors)
	];

	const checks: Check[] = [
		{ ...noDrcErrors(drc), points: 8 },
		{
			label: `RP2350 power pins decoupled within ${decoupling.maxMm} mm`,
			points: 8,
			...counted(decoupling.pinsWithin, decoupling.powerPins, 'pins')
		},
		{
			...powerTraces('Charger output and battery traces', POWER_PATH_AMPS, audit.powerPaths),
			points: 7
		},
		{
			label: 'Exposed pads with enough vias to a plane',
			points: 7,
			...counted(
				layout.thermal.pads.filter((pad) => pad.share >= 1).length,
				layout.thermal.pads.length,
				'pads'
			)
		},
		{ ...gerbersMatch(evidence.fab), points: 6 },
		{ ...noCopperChanges(evidence.fixes), points: 6 },
		{ ...fabNotesOrderable(evidence.needsFixes.fabNotes), points: 6 },
		{
			label: `Buses with at least ${GROUNDED_SHARE * 100}% of their length over ground`,
			points: 6,
			share: groundedBuses.length / GROUNDED_BUSES.length,
			detail: groundedBuses.map(([, label]) => label).join(', ') || 'none'
		},
		{
			label: 'USB ESD protection',
			points: 6,
			...yes(usb.esd.length > 0, usb.esd.length ? usb.esd.join(', ') : 'none on D+ and D−')
		},
		{ ...connectorsMate(review), points: 5 },
		{
			label: 'Antenna keepout free of copper',
			points: 5,
			...(keepouts.length
				? yes(keepoutClear, keepoutClear ? 'no copper inside' : 'copper inside')
				: yes(false, 'no keepout'))
		},
		{ ...bomLinesOrderable(evidence.needsFixes.bomLines), points: 5 },
		{ ...directRoutes('USB, QSPI, microSD and crystal', audit.routes), points: 4 },
		{ ...deliverables(evidence.deliverables), points: 3 },
		{ ...models3d(audit.parts, evidence.missing3dModels.count), points: 3 },
		{ ...silkscreenText(layout.silkscreen), points: 3 },
		{ ...placementMatches(evidence.placement), points: 3 },
		{
			label: 'Battery monitor drain',
			points: 2,
			...yes(
				drainMicroamps <= DRAIN_MAX_UA,
				`${round(drainMicroamps, 1)} µA unswitched, ${DRAIN_MAX_UA} µA allowed`
			)
		},
		{ ...boardSize(evidence.boardSizeMm, FEATHER_MM, ZERO_SIZE_FACTOR), points: 2 },
		{ ...supplierNumbers(evidence.suppliers), points: 2 },
		{
			...connectorsAtEdge('USB-C, microSD, Qwiic and battery connectors', audit.connectors),
			points: 1
		},
		{ label: 'USB series resistors', points: 1, ...counted(seriesResistors, 2, 'lines') },
		{ ...schematicErc(evidence.erc), points: 1 }
	];

	return grade(checks, fatal);
}
