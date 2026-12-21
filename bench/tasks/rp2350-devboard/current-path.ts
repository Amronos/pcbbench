import type { Board, Footprint, Pad, Point, Track } from '../../board.ts';
import { SERIES_PART } from '../../gates.ts';
import {
	distance,
	isInside,
	pointToSegment,
	segmentToPolygon,
	trackLength
} from '../../geometry.ts';
import { isGround, terminals } from '../../netlist.ts';

// Tracks shorter than this shed their heat into the copper around them.
const SHORT_TRACK_MM = 1;

const onLayer = (pad: Pad, layer: string) =>
	pad.layers.includes(layer) || pad.layers.includes('*.Cu');

// Pads of parts that pass a supply straight through, joined as if they were one pad.
function passThrough(footprint: Footprint) {
	const pads = terminals(footprint);

	if (SERIES_PART.test(footprint.ref) && pads.length === 2) return pads;

	return /^Q\d/.test(footprint.ref) ? pads.filter((pad) => !/^G/i.test(pad.pinFunction)) : [];
}

// The hottest track on the coolest copper path from one part's pads to another's, found by adding
// tracks from coolest to hottest until the two parts connect. Pours, vias and pads cost nothing.
export function hottestOnPath(
	board: Board,
	from: ReadonlyArray<Pad>,
	to: Footprint,
	riseC: (track: Track) => number
) {
	const { footprints, copper } = board;
	const nets = new Set(from.map((pad) => pad.net));
	const series = footprints.map(passThrough);

	for (const net of nets)
		for (const pads of series)
			if (pads.some((pad) => pad.net === net))
				for (const pad of pads) if (!isGround(pad.net)) nets.add(pad.net);

	const pads = footprints.flatMap((footprint) =>
		terminals(footprint).filter((pad) => nets.has(pad.net))
	);

	const vias = copper.vias.filter((via) => nets.has(via.net));

	const fills = copper.zones.filter((zone) => nets.has(zone.net)).flatMap((zone) => zone.fills);

	const tracks = copper.tracks
		.filter((track) => nets.has(track.net))
		.map((track) => ({
			...track,
			riseC: trackLength(track) < SHORT_TRACK_MM ? 0 : riseC(track)
		}))
		.sort((a, b) => a.riseC - b.riseC);

	// Union-find over pads, then vias, fills and tracks, numbered in that order.
	const parent = Array.from(
		{ length: pads.length + vias.length + fills.length + tracks.length },
		(_, i) => i
	);

	const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));

	const join = (a: number, b: number) => {
		parent[root(a)] = root(b);
	};

	const viaId = (i: number) => pads.length + i;
	const fillId = (i: number) => pads.length + vias.length + i;
	const trackId = (i: number) => pads.length + vias.length + fills.length + i;

	const padAt = (pad: Pad, point: Point, reach: number) =>
		isInside(point, pad.outline) || segmentToPolygon(point, point, pad.outline) <= reach;

	for (const series of footprints.map(passThrough))
		for (const pad of series.slice(1)) join(pads.indexOf(pad), pads.indexOf(series[0]!));

	fills.forEach((fill, f) => {
		pads.forEach((pad, p) => {
			if (onLayer(pad, fill.layer) && isInside(pad, fill.outline)) join(p, fillId(f));
		});
		vias.forEach((via, v) => {
			if (isInside(via, fill.outline)) join(viaId(v), fillId(f));
		});
	});

	vias.forEach((via, v) => {
		pads.forEach((pad, p) => {
			if (padAt(pad, via, via.size / 2)) join(viaId(v), p);
		});
	});

	const ends = (track: Track) => [track.start, track.end];

	const touching = (track: Track, t: number) => [
		...pads.flatMap((pad, p) =>
			onLayer(pad, track.layer) && ends(track).some((end) => padAt(pad, end, track.width / 2))
				? [p]
				: []
		),
		...vias.flatMap((via, v) =>
			ends(track).some((end) => distance(end, via) <= via.size / 2) ? [viaId(v)] : []
		),
		...fills.flatMap((fill, f) =>
			fill.layer === track.layer && ends(track).some((end) => isInside(end, fill.outline))
				? [fillId(f)]
				: []
		),
		...tracks
			.slice(0, t)
			.flatMap((other, o) =>
				other.layer === track.layer &&
				(ends(track).some(
					(end) => pointToSegment(end, other.start, other.end) <= other.width / 2
				) ||
					ends(other).some((end) => pointToSegment(end, track.start, track.end) <= track.width / 2))
					? [trackId(o)]
					: []
			)
	];

	const sources = from.map((pad) => pads.indexOf(pad));
	const targets = terminals(to).flatMap((pad) => (nets.has(pad.net) ? [pads.indexOf(pad)] : []));

	const connected = () =>
		sources.some((source) => targets.some((target) => root(source) === root(target)));

	if (connected()) return { riseC: 0, track: undefined };

	for (const [t, track] of tracks.entries()) {
		for (const item of touching(track, t)) join(trackId(t), item);

		if (connected()) return { riseC: track.riseC, track };
	}

	return undefined;
}
