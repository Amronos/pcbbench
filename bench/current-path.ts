import type { Board, Footprint, Pad, Point, Track } from './board.ts';
import { distance, isInside, pointToSegment, segmentToPolygon, trackLength } from './geometry.ts';
import { passThroughPads, supplyNets, terminals } from './netlist.ts';

// Narrow runs shorter than this shed their heat into the copper around them.
export const SHORT_RUN_MM = 1;

const SAMPLE_MM = 0.02;

const onLayer = (pad: Pad, layer: string) =>
	pad.layers.includes(layer) || pad.layers.includes('*.Cu');

const padAt = (pad: Pad, point: Point, reach: number) =>
	segmentToPolygon(point, point, pad.outline) <= reach;

const ends = (track: Track) => [track.start, track.end];

const endsOn = (a: Track, b: Track) =>
	ends(a).some((end) => pointToSegment(end, b.start, b.end) <= b.width / 2);

const touching = (a: Track, b: Track) => a.layer === b.layer && (endsOn(a, b) || endsOn(b, a));

function uncoveredMm(track: Track, covered: (point: Point) => boolean) {
	const { start, end } = track;
	const mm = trackLength(track);
	const samples = Math.ceil(mm / SAMPLE_MM);

	const uncovered = Array.from({ length: samples }, (_, i) => (i + 0.5) / samples).filter(
		(t) => !covered({ x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) })
	);

	return samples ? (mm * uncovered.length) / samples : 0;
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

	const nets = supplyNets(
		footprints,
		from.map((pad) => pad.net)
	);

	const series = footprints.map(passThroughPads);

	const pads = footprints.flatMap((footprint) =>
		terminals(footprint).filter((pad) => nets.has(pad.net))
	);

	const vias = copper.vias.filter((via) => nets.has(via.net));

	const fills = copper.zones.flatMap((zone) => (nets.has(zone.net) ? zone.fills : []));

	const rated = copper.tracks.flatMap((track) =>
		nets.has(track.net) ? [{ ...track, riseC: riseC(track) }] : []
	);

	// Length of the touching tracks at least as hot as this one, outside pads, vias, pours and
	// cooler tracks.
	const runMm = (track: (typeof rated)[number]) => {
		const run = new Set([track]);

		for (const member of run)
			for (const other of rated)
				if (other.riseC >= track.riseC && touching(member, other)) run.add(other);

		const cooler = rated.filter(
			(other) => other.layer === track.layer && other.riseC < track.riseC
		);

		const covered = (point: Point) =>
			pads.some((pad) => onLayer(pad, track.layer) && isInside(point, pad.outline)) ||
			vias.some((via) => distance(point, via) <= via.size / 2) ||
			fills.some((fill) => fill.layer === track.layer && isInside(point, fill.outline)) ||
			cooler.some((other) => pointToSegment(point, other.start, other.end) <= other.width / 2);

		return [...run].reduce((total, member) => total + uncoveredMm(member, covered), 0);
	};

	const tracks = rated
		.map((track) => ({ ...track, riseC: runMm(track) < SHORT_RUN_MM ? 0 : track.riseC }))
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
			if (pointToSegment(via, track.start, track.end) <= (track.width + via.size) / 2)
				join(id, viaId(v));
		});

		fills.forEach((fill, f) => {
			if (fill.layer === track.layer && endpoints.some((end) => isInside(end, fill.outline)))
				join(id, fillId(f));
		});

		for (let i = 0; i < t; i++) {
			const other = tracks[i]!;

			if (touching(track, other)) join(id, trackId(i));
		}

		if (connected()) return { riseC: track.riseC, track };
	}

	return undefined;
}
