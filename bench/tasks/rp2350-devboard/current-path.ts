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

const padAt = (pad: Pad, point: Point, reach: number) =>
	segmentToPolygon(point, point, pad.outline) <= reach;

const ends = (track: Track) => [track.start, track.end];

const endsOn = (a: Track, b: Track) =>
	ends(a).some((end) => pointToSegment(end, b.start, b.end) <= b.width / 2);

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

	// Set iteration also visits nets reached through earlier parts.
	for (const net of nets) {
		for (const group of series) {
			if (!group.some((pad) => pad.net === net)) continue;

			for (const pad of group) if (!isGround(pad.net)) nets.add(pad.net);
		}
	}

	const pads = footprints.flatMap((footprint) =>
		terminals(footprint).filter((pad) => nets.has(pad.net))
	);

	const vias = copper.vias.filter((via) => nets.has(via.net));

	const fills = copper.zones.flatMap((zone) => (nets.has(zone.net) ? zone.fills : []));

	const tracks = copper.tracks
		.flatMap((track) => {
			if (!nets.has(track.net)) return [];

			return [{ ...track, riseC: trackLength(track) < SHORT_TRACK_MM ? 0 : riseC(track) }];
		})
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

	for (const [first, ...rest] of series) {
		if (!first) continue;

		for (const pad of rest) join(pads.indexOf(pad), pads.indexOf(first));
	}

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

	const sources = from.map((pad) => pads.indexOf(pad));
	const targets = terminals(to).flatMap((pad) => (nets.has(pad.net) ? [pads.indexOf(pad)] : []));

	const connected = () =>
		sources.some((source) => targets.some((target) => root(source) === root(target)));

	if (connected()) return { riseC: 0, track: undefined };

	for (const [t, track] of tracks.entries()) {
		const id = trackId(t);
		const endpoints = ends(track);

		pads.forEach((pad, p) => {
			if (onLayer(pad, track.layer) && endpoints.some((end) => padAt(pad, end, track.width / 2)))
				join(id, p);
		});

		vias.forEach((via, v) => {
			if (endpoints.some((end) => distance(end, via) <= via.size / 2)) join(id, viaId(v));
		});

		fills.forEach((fill, f) => {
			if (fill.layer === track.layer && endpoints.some((end) => isInside(end, fill.outline)))
				join(id, fillId(f));
		});

		for (let i = 0; i < t; i++) {
			const other = tracks[i]!;

			if (other.layer === track.layer && (endsOn(track, other) || endsOn(other, track)))
				join(id, trackId(i));
		}

		if (connected()) return { riseC: track.riseC, track };
	}

	return undefined;
}
