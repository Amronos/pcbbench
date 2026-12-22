import type { Board, Footprint, Pad, Point, Track } from './board.ts';
import { hottestOnPath } from './current-path.ts';
import { boundingBox, distance, segmentToPolygon, trackLength } from './geometry.ts';
import { isGround, terminals } from './netlist.ts';

export const RISE_FULL_C = 10;
export const RISE_ZERO_C = 30;

// Copper thickness for a board without a stackup, as PCBWay builds by default.
const DEFAULT_COPPER_MM = { outer: 0.035, inner: 0.0175 };

export const DETOUR_FACTOR = 1.5;

// Allow extra length to escape fine-pitch pads.
export const DETOUR_ALLOWANCE_MM = 5;

// Route points fall to none at this much length beyond the allowance, summed over the nets.
export const DETOUR_ZERO_MM = 100;
export const EDGE_REACH_MM = 1;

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

function riseC(amps: number, widthMm: number, thicknessMm: number, outer: boolean) {
	const oz = thicknessMm / OZ_MM;

	const { K, a, b, c } = outer
		? IPC_2152.outer
		: IPC_2152.inner.reduce((best, fit) =>
				Math.abs(fit.oz - oz) < Math.abs(best.oz - oz) ? fit : best
			);

	return K * amps ** a * (widthMm / MM_PER_MIL) ** b * (thicknessMm / MM_PER_MIL) ** c;
}

// The hottest track on the coolest copper path from some pads to a part, at the given current.
export function powerPath(board: Board, amps: number, from: ReadonlyArray<Pad>, to?: Footprint) {
	const trackRise = ({ layer, width }: Track) => {
		const outer = /^[FB]\.Cu$/.test(layer);
		const stacked = board.copper.stackup.find((item) => item.name === layer)?.thickness;

		return riseC(amps, width, stacked || DEFAULT_COPPER_MM[outer ? 'outer' : 'inner'], outer);
	};

	return from.length && to ? hottestOnPath(board, from, to, trackRise) : undefined;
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

// Each routed net's copper length against the shortest tree joining its pads.
export function routes({ footprints, copper }: Board, nets: ReadonlyArray<string>) {
	const padsByNet = Map.groupBy(footprints.flatMap(terminals), (pad) => pad.net);
	const tracksByNet = Map.groupBy(copper.tracks, (track) => track.net);
	const viasByNet = Map.groupBy(copper.vias, (via) => via.net);

	return [...new Set(nets)].flatMap((net) => {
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
				allowedMm: DETOUR_FACTOR * directMm + DETOUR_ALLOWANCE_MM
			}
		];
	});
}

export function edgeDistances({ footprints, edges }: Board, refs: ReadonlyArray<string>) {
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

	return refs.flatMap((ref) => {
		const footprint = footprints.find((candidate) => candidate.ref === ref);

		return footprint ? [{ ref, edgeMm: edgeMm(footprint) }] : [];
	});
}

// Diodes whose cathode is on ground and whose anode is on a supply conduct across that supply.
export function reversedDiodes({ footprints }: Board) {
	const cathode = (footprint: Footprint) =>
		footprint.pads.find((pad) => /^K/i.test(pad.pinFunction)) ??
		(UNIDIRECTIONAL_TVS.test(footprint.mpn)
			? footprint.pads.find((pad) => pad.number === '1')
			: undefined);

	return footprints.flatMap((footprint) => {
		if (!/^D\d/.test(footprint.ref)) return [];
		const pads = terminals(footprint);
		const k = cathode(footprint);

		if (pads.length !== 2 || !k || !isGround(k.net)) return [];
		const anode = pads.find((pad) => pad.net !== k.net);

		return anode && SUPPLY.test(anode.net)
			? [{ ref: footprint.ref, mpn: footprint.mpn, anode: anode.net }]
			: [];
	});
}
