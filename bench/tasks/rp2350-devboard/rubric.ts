import type { Board } from '../../board.ts';
import {
	counted,
	diodesFaceRightWay,
	directRoutes,
	falloff,
	gates,
	noShorts,
	noUnconnected,
	requiredConnectorsMate,
	requiredFeatures,
	type ConnectorReview
} from '../../checks.ts';
import { commonChecks, type CommonEvidence } from '../../common.ts';
import { round } from '../../geometry.ts';
import { RETURN_DETOUR_FULL_MM, RETURN_DETOUR_ZERO_MM, type NetReturn } from '../../return-path.ts';
import { grade, type Check, type Fatal, type Severity, type Status } from '../../rubric.ts';
import type { Audit } from './audit.ts';
import { CIRCUIT_LABELS } from './circuit.ts';
import { FEATURE_LABELS, GATE_LABELS } from './qualification.ts';
import { radioAccess } from './radio.ts';

// Area reference for the layout report, not a scoring target.
export const FEATHER_MM = { width: 50.8, height: 22.8 };
export const GROUNDED_SHARE = 0.9;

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

const buses = [
	['usb', 'USB'],
	['qspi', 'QSPI'],
	['microSd', 'microSD']
] as const;

const returnShare = ({ mm, referencedMm, detour }: NetReturn) =>
	mm > 0
		? Math.min(1, referencedMm / mm / GROUNDED_SHARE) *
			falloff(detour?.mm ?? 0, RETURN_DETOUR_FULL_MM, RETURN_DETOUR_ZERO_MM)
		: 0;

export const busReturns = (returnPaths: Audit['returnPaths']) =>
	buses.map(([bus, label]) => {
		const nets = returnPaths[bus];
		const sum = (key: 'mm' | 'referencedMm') => nets.reduce((total, net) => total + net[key], 0);

		const longest =
			nets
				.flatMap(({ net, detour }) => (detour ? [{ net, ...detour }] : []))
				.toSorted((a, b) => b.mm - a.mm)[0] ?? null;

		return {
			label,
			nets,
			mm: sum('mm'),
			referencedMm: sum('referencedMm'),
			longest,
			share: nets.length
				? nets.reduce((total, net) => total + returnShare(net), 0) / nets.length
				: 0
		};
	});

type Weight = [points: number, severity: Severity | undefined, feature: string];

const weights: Record<keyof Audit['circuit'], Weight> = {
	supplies: [3, 'fundamental', 'rp2350'],
	coreRegulator: [3, 'fundamental', 'rp2350'],
	boot: [2, 'fundamental', 'rp2350'],
	flash: [4, 'fundamental', 'qspiFlash'],
	psram: [4, 'major', 'psram'],
	usbPower: [2, 'major', 'usbC'],
	usbCc: [2, 'major', 'usbC'],
	usbData: [4, 'major', 'usbC'],
	isolation: [3, 'catastrophic', 'rp2350'],
	regulator: [4, 'fundamental', 'rp2350'],
	battery: [4, 'major', 'chargerWithPowerPath'],
	charger: [3, 'major', 'chargerWithPowerPath'],
	batteryMonitoring: [3, 'major', 'batteryMonitoring'],
	wifiBle: [4, 'major', 'wifiBle'],
	microSd: [4, 'major', 'microSd'],
	qwiic: [3, 'major', 'qwiic'],
	rgbLed: [2, undefined, 'rgbLed']
};

const weightByName = new Map(Object.entries(weights));

function scored(finding: Fatal, points: number, severity?: Severity): Check & Fatal {
	return { ...finding, points, severity, share: Number(finding.status === 'passed') };
}

function unknown(label: string, detail: string): Fatal {
	return { label, detail, status: 'unverified' };
}

export function rubric(
	evidence: Evidence,
	audit: Audit,
	review: ConnectorReview | undefined,
	board: Board
) {
	const { design, layout, drc, features } = evidence;

	const {
		decoupling,
		antennaKeepout: { keepouts }
	} = design;

	const { pads } = layout.thermal;
	const diodes = diodesFaceRightWay(audit.reversedDiodes);

	const wiring = Object.entries(audit.circuit).map(([name, finding]) => {
		const [points, severity, feature] = weightByName.get(name)!;
		const label = CIRCUIT_LABELS.get(name)!;

		if (name === 'isolation' && diodes.status === 'failed')
			return scored({ ...diodes, label }, points, 'catastrophic');

		const check =
			features[feature]?.status === 'found' || finding.status === 'failed'
				? { label, status: finding.status, detail: finding.detail }
				: unknown(label, `No confirmed ${FEATURE_LABELS.get(feature)}`);

		return { ...scored(check, points, finding.impact ?? severity), required: true };
	});

	const gate = (name: string) =>
		gates(evidence.gates, new Map([[name, GATE_LABELS.get(name)!]]))[0]!;

	const clock = gate('crystal');
	const buttons = gate('buttons');
	const radioLabel = 'C3 download access or RM2 host interrupt';

	const radio =
		features.wifiBle?.status === 'found'
			? { label: radioLabel, ...radioAccess(board) }
			: unknown(radioLabel, 'No confirmed radio');

	const mating =
		review && new Set(audit.connectors.map(({ ref }) => ref)).size === 4
			? requiredConnectorsMate(review, audit.connectors)
			: unknown(
					'Required connectors can be mated',
					'Need a review covering USB, cell, microSD and Qwiic'
				);

	const fatal = [
		requiredFeatures(features, FEATURE_LABELS),
		clock,
		...wiring,
		diodes,
		noShorts(drc),
		noUnconnected(drc),
		mating
	];

	const keepoutLabel = 'Declared antenna keepout free of copper';

	const clear = keepouts.every(
		({ copperInside: c }) => !c.tracks && !c.vias && !c.zoneFills.length && !c.pads.length
	);

	const returns = busReturns(audit.returnPaths);
	const route = directRoutes('USB, QSPI and crystal', audit.routes);
	const bypassLabel = 'Local bypass capacitors for flash, PSRAM, microSD and radio';
	const thermalLabel = 'Exposed pads with enough vias to a plane';
	const pinLabel = `RP2350 power pins decoupled within ${decoupling.maxMm} mm`;

	const checks: Check[] = [
		...wiring,
		scored(clock, 2, 'major'),
		scored(buttons, 2),
		scored(radio, 2),
		scored(mating, 2, 'major'),
		decoupling.powerPins
			? {
					label: pinLabel,
					points: 2,
					...counted(decoupling.pinsWithin, decoupling.powerPins, 'pins')
				}
			: scored(unknown(pinLabel, 'No supply pins measured'), 2),
		audit.bypass.length && audit.bypass.every(({ pin }) => !pin.includes('?'))
			? {
					label: bypassLabel,
					points: 1,
					share:
						audit.bypass.reduce(
							(sum, { mm }) =>
								sum + (mm === null ? 0 : falloff(mm, decoupling.maxMm, 2 * decoupling.maxMm)),
							0
						) / audit.bypass.length,
					detail: audit.bypass
						.map(({ pin, mm }) => `${pin} ${mm === null ? 'no bypass' : `${round(mm, 1)} mm`}`)
						.join(', ')
				}
			: scored(unknown(bypassLabel, 'Incomplete peripheral pin map'), 1),
		pads.length
			? {
					label: thermalLabel,
					points: 1,
					share: pads.reduce((total, pad) => total + pad.share, 0) / pads.length,
					detail: pads
						.map((pad) => `${pad.ref} ${pad.vias} of ${pad.minVias} reference vias`)
						.join(', ')
				}
			: scored(unknown(thermalLabel, 'No exposed pads measured'), 1),
		keepouts.length && features.wifiBle?.status === 'found'
			? scored(
					{
						label: keepoutLabel,
						status: clear ? 'passed' : 'failed',
						detail: clear ? 'No copper inside declared region' : 'Copper inside declared region'
					},
					1
				)
			: scored(unknown(keepoutLabel, 'No radio keepout measured'), 1),
		audit.routes.length
			? { ...route, points: 1 }
			: scored(unknown(route.label, 'No routes measured'), 1),
		...returns.map(({ label, nets, mm, share, longest }) => {
			const title = `${label} signal return paths`;
			const points = label === 'QSPI' ? 1 : 0.5;

			if (!mm || nets.some((net) => !net.mm))
				return scored(unknown(title, 'No complete route measurements'), points);

			return {
				label: title,
				points,
				share,
				detail: `${nets.length} nets, ${round(mm, 1)} mm${longest ? `; worst detour ${longest.net}: ${longest.mm} mm` : ''}`
			};
		}),
		...commonChecks(evidence, board)
	];

	return grade(checks, fatal);
}
