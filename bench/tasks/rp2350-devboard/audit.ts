import type { Board, Footprint, Point, Track } from '../../board.ts';
import { CHARGER_PINS } from '../../gates.ts';
import { boundingBox, distance, segmentToPolygon, trackLength } from '../../geometry.ts';
import { isGround, terminals } from '../../netlist.ts';
import { hottestOnPath } from './current-path.ts';

// The judge prompt takes the charger output and battery path at 1.5 A.
export const POWER_PATH_AMPS = 1.5;

// IPC-2221 temperature rise: full points at or below the first, none at the second, which also
// caps the board as needing new copper.
export const RISE_FULL_C = 10;
export const RISE_CAP_C = 30;

// Copper thickness for a board without a stackup, as PCBWay builds by default.
const DEFAULT_COPPER_MM = { outer: 0.035, inner: 0.0175 };

// A routed net is direct when its copper is no longer than this multiple of the shortest tree
// joining its pads, plus a fixed allowance for escaping fine-pitch pads.
export const DETOUR_FACTOR = 1.5;
export const DETOUR_ALLOWANCE_MM = 5;

// How far a connector's courtyard may sit from the board outline.
export const EDGE_REACH_MM = 1;

// Card detect is a static signal, so its route length doesn't matter.
const CARD_DETECT = /DET|_CD$/i;

// Unidirectional TVS diodes, whose pad 1 is the cathode in their SOD-123F, SMA and SMB packages.
const UNIDIRECTIONAL_TVS = /^(SMF|SMAJ|SMBJ|SMCJ|P6SMB|1SMA)\d+(\.\d+)?A(?!\w*CA)/i;

const MM_PER_MIL = 0.0254;

// IPC-2221: I = k·ΔT^0.44·A^0.725, with A in square mils.
function riseC(widthMm: number, thicknessMm: number, outer: boolean) {
	const k = outer ? 0.048 : 0.024;
	const area = (widthMm / MM_PER_MIL) * (thicknessMm / MM_PER_MIL);

	return (POWER_PATH_AMPS / (k * area ** 0.725)) ** (1 / 0.44);
}

// Prim's algorithm over pad centers.
function spanningTreeMm(points: ReadonlyArray<Point>) {
	const [first, ...rest] = points;

	if (!first) return 0;
	const reach = rest.map((point) => distance(point, first));
	const joined = rest.map(() => false);
	let total = 0;

	for (let step = 0; step < rest.length; step++) {
		const next = reach.reduce(
			(best, mm, i) => (!joined[i] && (best < 0 || mm < reach[best]!) ? i : best),
			-1
		);

		joined[next] = true;
		total += reach[next]!;
		rest.forEach((point, i) => {
			reach[i] = Math.min(reach[i]!, distance(point, rest[next]!));
		});
	}

	return total;
}

export type AuditContext = {
	chargerRef: string | undefined;
	batteryRef: string | undefined;
	regulatorRef: string | undefined;
	edgeRefs: readonly string[];
	crystalRefs: readonly string[];
	busNets: ReadonlyArray<readonly string[]>;
};

type Refs = { refs: readonly string[] };

// What check.ts already found in the archived metrics: which parts are which, and the bus nets.
export type AuditMetrics = {
	features: Record<string, Refs>;
	gates: Record<string, Refs>;
	layout: { grounding: Record<'usb' | 'qspi' | 'microSd', { nets: readonly string[] }> };
};

export function auditContext({ features, gates, layout }: AuditMetrics): AuditContext {
	const [usb] = features.usbC?.refs ?? [];
	const [charger] = features.chargerWithPowerPath?.refs ?? [];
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

	const padsOn = (net: string) =>
		footprints.flatMap((footprint) => terminals(footprint).filter((pad) => pad.net === net));

	const charger = byRef.get(context.chargerRef ?? '');
	const pins = CHARGER_PINS.find(([pattern]) => pattern.test(charger?.mpn ?? ''))?.[1];

	const thicknessMm = (layer: string) => {
		const outer = /^[FB]\.Cu$/.test(layer);
		const stacked = copper.stackup.find((item) => item.name === layer)?.thickness;

		return { outer, mm: stacked || DEFAULT_COPPER_MM[outer ? 'outer' : 'inner'] };
	};

	const trackRise = (track: Track) => {
		const { outer, mm } = thicknessMm(track.layer);

		return riseC(track.width, mm, outer);
	};

	const powerPaths = (
		[
			['battery', pins?.battery, context.batteryRef],
			['charger output', pins?.system, context.regulatorRef]
		] as const
	).map(([path, pin, ref]) => {
		const from = charger?.pads.filter((pad) => pad.number === pin) ?? [];
		const to = byRef.get(ref ?? '');
		const hottest = from.length && to ? hottestOnPath(board, from, to, trackRise) : undefined;

		return { path, net: from[0]?.net ?? '', to: ref, hottest };
	});

	const crystalNets = context.crystalRefs.flatMap((ref) =>
		(byRef.get(ref)?.pads ?? []).map((pad) => pad.net)
	);

	const routeNets = [...new Set([...context.busNets.flat(), ...crystalNets])].filter(
		(net) => net && !isGround(net) && !CARD_DETECT.test(net)
	);

	const routes = routeNets.flatMap((net) => {
		const pads = padsOn(net);

		const routedMm = copper.tracks
			.filter((track) => track.net === net)
			.reduce((total, track) => total + trackLength(track), 0);

		if (pads.length < 2 || !routedMm) return [];
		const directMm = spanningTreeMm(pads);

		return [
			{
				net,
				routedMm,
				directMm,
				vias: copper.vias.filter((via) => via.net === net).length,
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
		const pads = terminals(footprint);
		const k = cathode(footprint);
		const anode = pads.find((pad) => pad.net !== k?.net);

		if (!/^D\d/.test(footprint.ref) || pads.length !== 2 || !k || !anode) return [];

		return isGround(k.net) && isSupply(anode.net)
			? [{ ref: footprint.ref, mpn: footprint.mpn, anode: anode.net }]
			: [];
	});

	return { powerPaths, routes, connectors, reversedDiodes };
}

const isSupply = (net: string) => /VBUS|VBAT|BAT|VSYS|SYS|VIN|3V3|5V/i.test(net);

export type Audit = ReturnType<typeof audit>;
