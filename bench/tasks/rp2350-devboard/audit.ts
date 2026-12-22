import type { Board, Footprint, Point, Track } from '../../board.ts';
import { CHARGER_PINS } from '../../gates.ts';
import { boundingBox, distance, segmentToPolygon, trackLength } from '../../geometry.ts';
import { isGround, terminals } from '../../netlist.ts';
import { hottestOnPath } from './current-path.ts';

// The judge prompt takes the charger output and battery path at 1.5 A.
export const POWER_PATH_AMPS = 1.5;

export const RISE_FULL_C = 10;
export const RISE_ZERO_C = 30;

// Copper thickness for a board without a stackup, as PCBWay builds by default.
const DEFAULT_COPPER_MM = { outer: 0.035, inner: 0.0175 };

export const DETOUR_FACTOR = 1.5;

// Allow extra length to escape fine-pitch pads.
export const DETOUR_ALLOWANCE_MM = 5;
export const EDGE_REACH_MM = 1;

// Card detect is a static signal, so its route length doesn't matter.
const CARD_DETECT = /DET|_CD$/i;

// Pad 1 is the cathode on these unidirectional TVS diodes.
const UNIDIRECTIONAL_TVS = /^(SMF|SMAJ|SMBJ|SMCJ|P6SMB|1SMA)\d+(\.\d+)?A(?!\w*CA)/i;
const SUPPLY = /VBUS|BAT|SYS|VIN|3V3|5V/i;

const MM_PER_MIL = 0.0254;

const OZ_MM = 0.035;

// Brooks and Adam's fit to the IPC-2152 data, as KiCad's calculator uses: ΔT = K·I^a·W^b·Th^c, with W and
// Th in mils. Inner coefficients come from the nearest copper weight.
const IPC_2152 = {
	outer: { K: 215.3, a: 2, b: -1.15, c: -1 },
	inner: [
		{ oz: 0.5, K: 120, a: 2, b: -1.1, c: -1.52 },
		{ oz: 1, K: 200, a: 1.9, b: -1.1, c: -1.52 },
		{ oz: 2, K: 300, a: 2, b: -1.15, c: -1.52 },
		{ oz: 3, K: 262.5, a: 1.9, b: -1.15, c: -1.52 }
	]
};

function riseC(widthMm: number, thicknessMm: number, outer: boolean) {
	const oz = thicknessMm / OZ_MM;

	const { K, a, b, c } = outer
		? IPC_2152.outer
		: IPC_2152.inner.reduce((best, fit) =>
				Math.abs(fit.oz - oz) < Math.abs(best.oz - oz) ? fit : best
			);

	return K * POWER_PATH_AMPS ** a * (widthMm / MM_PER_MIL) ** b * (thicknessMm / MM_PER_MIL) ** c;
}

// Prim's algorithm over pad centers.
function spanningTreeMm(points: ReadonlyArray<Point>) {
	const [first, ...rest] = points;

	if (!first) return 0;
	const remaining = rest.map((point) => ({ point, mm: distance(point, first) }));
	let total = 0;

	while (remaining.length) {
		const next = remaining.reduce((best, pad) => (pad.mm < best.mm ? pad : best));
		remaining.splice(remaining.indexOf(next), 1);
		total += next.mm;

		for (const pad of remaining) pad.mm = Math.min(pad.mm, distance(pad.point, next.point));
	}

	return total;
}

type AuditContext = ReturnType<typeof auditContext>;

type Refs = { refs: readonly string[] };

type AuditMetrics = {
	features: Record<string, Refs>;
	gates: Record<string, Refs>;
	layout: { grounding: Record<'usb' | 'qspi' | 'microSd', { nets: readonly string[] }> };
};

export function auditContext({ features, gates, layout }: AuditMetrics) {
	const usb = features.usbC?.refs[0];
	const charger = features.chargerWithPowerPath?.refs[0];
	const powerPath = gates.powerPath?.refs ?? [];
	const battery = powerPath.find((ref) => /^J\d/.test(ref) && ref !== usb);

	return {
		chargerRef: charger,
		batteryRef: battery,
		regulatorRef: powerPath.find((ref) => /^U\d/.test(ref) && ref !== charger),
		edgeRefs: [usb, features.microSd?.refs[0], features.qwiic?.refs[0], battery].filter(
			(ref) => ref !== undefined
		),
		crystalRefs: gates.crystal?.refs ?? [],
		busNets: [layout.grounding.usb.nets, layout.grounding.qspi.nets, layout.grounding.microSd.nets]
	};
}

export function audit(board: Board, context: AuditContext) {
	const { footprints, copper, edges } = board;
	const byRef = new Map(footprints.map((footprint) => [footprint.ref, footprint]));

	const charger = byRef.get(context.chargerRef ?? '');
	const pins = CHARGER_PINS.find(([pattern]) => pattern.test(charger?.mpn ?? ''))?.[1];

	const trackRise = ({ layer, width }: Track) => {
		const outer = /^[FB]\.Cu$/.test(layer);
		const stacked = copper.stackup.find((item) => item.name === layer)?.thickness;
		const thickness = stacked || DEFAULT_COPPER_MM[outer ? 'outer' : 'inner'];

		return riseC(width, thickness, outer);
	};

	const powerPath = (path: string, pin: string | undefined, ref: string | undefined) => {
		const from = charger?.pads.filter((pad) => pad.number === pin) ?? [];
		const to = byRef.get(ref ?? '');
		const hottest = from.length && to ? hottestOnPath(board, from, to, trackRise) : undefined;

		return { path, net: from[0]?.net ?? '', to: ref, hottest };
	};

	const powerPaths = [
		powerPath('battery', pins?.battery, context.batteryRef),
		powerPath('charger output', pins?.system, context.regulatorRef)
	];

	const crystalNets = context.crystalRefs.flatMap((ref) =>
		(byRef.get(ref)?.pads ?? []).map((pad) => pad.net)
	);

	const routeNets = [...new Set([...context.busNets.flat(), ...crystalNets])].filter(
		(net) => net && !isGround(net) && !CARD_DETECT.test(net)
	);

	const padsByNet = Map.groupBy(footprints.flatMap(terminals), (pad) => pad.net);
	const tracksByNet = Map.groupBy(copper.tracks, (track) => track.net);
	const viasByNet = Map.groupBy(copper.vias, (via) => via.net);

	const routes = routeNets.flatMap((net) => {
		const pads = padsByNet.get(net) ?? [];
		const tracks = tracksByNet.get(net) ?? [];
		const routedMm = tracks.reduce((total, track) => total + trackLength(track), 0);

		if (pads.length < 2 || !routedMm) return [];
		const directMm = spanningTreeMm(pads);

		return [
			{
				net,
				routedMm,
				directMm,
				vias: viasByNet.get(net)?.length ?? 0,
				direct: routedMm <= DETOUR_FACTOR * directMm + DETOUR_ALLOWANCE_MM
			}
		];
	});

	const edgeMm = (footprint: Footprint) => {
		const outline = boundingBox(
			footprint.courtyard.length
				? footprint.courtyard
				: footprint.pads.flatMap((pad) => pad.outline)
		);

		return Math.min(
			...edges.flatMap((line) =>
				line.slice(1).map((end, i) => segmentToPolygon(line[i]!, end, outline))
			)
		);
	};

	const connectors = context.edgeRefs.flatMap((ref) => {
		const footprint = byRef.get(ref);

		return footprint ? [{ ref, edgeMm: edgeMm(footprint) }] : [];
	});

	const cathode = (footprint: Footprint) =>
		footprint.pads.find((pad) => /^K/i.test(pad.pinFunction)) ??
		(UNIDIRECTIONAL_TVS.test(footprint.mpn)
			? footprint.pads.find((pad) => pad.number === '1')
			: undefined);

	const reversedDiodes = footprints.flatMap((footprint) => {
		if (!/^D\d/.test(footprint.ref)) return [];
		const pads = terminals(footprint);
		const k = cathode(footprint);

		if (pads.length !== 2 || !k || !isGround(k.net)) return [];
		const anode = pads.find((pad) => pad.net !== k.net);

		return anode && SUPPLY.test(anode.net)
			? [{ ref: footprint.ref, mpn: footprint.mpn, anode: anode.net }]
			: [];
	});

	return { parts: board.parts.length, powerPaths, routes, connectors, reversedDiodes };
}

export type Audit = ReturnType<typeof audit>;
