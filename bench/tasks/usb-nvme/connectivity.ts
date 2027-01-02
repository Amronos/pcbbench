import type { Board, Copper, Pad, Point, Track, Zone } from '../../board.ts';
import { arcThrough, pointToSegment, segmentToPolygon } from '../../geometry.ts';

type Via = Copper['vias'][number];

type Fill = Zone['fills'][number];

type Conductor = Pad | Track | Via | Fill;

// A ground fill can have 50,000 vertices. Index edges by millimeter strip for repeated queries.
function insideFill(outline: Point[]) {
	const rows = new Map<number, [Point, Point][]>();

	for (const [i, a] of outline.entries()) {
		const b = outline[(i + 1) % outline.length]!;

		if (a.y === b.y) continue;
		const edge: [Point, Point] = [a, b];

		for (let y = Math.floor(Math.min(a.y, b.y)); y < Math.max(a.y, b.y); y++) {
			const row = rows.get(y);

			if (row) row.push(edge);
			else rows.set(y, [edge]);
		}
	}

	return ({ x, y }: Point) => {
		let inside = false;

		for (const [a, b] of rows.get(Math.floor(y)) ?? []) {
			if (a.y > y === b.y > y) continue;

			if (x < a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
		}

		return inside;
	};
}

function segments(track: Track) {
	const { start, mid, end } = track;

	if (!mid) return [track];
	const points = arcThrough(start, mid, end);

	return points
		.slice(1)
		.map((point, i) => ({ ...track, start: points[i]!, mid: null, end: point }));
}

const onLayer = (pad: Pad, layer: string) =>
	pad.layers.includes(layer) || pad.layers.includes('*.Cu');

function endpointTouches(a: Track, b: Track) {
	const reach = (a.width + b.width) / 2;

	return (
		pointToSegment(a.start, b.start, b.end) <= reach ||
		pointToSegment(a.end, b.start, b.end) <= reach
	);
}

function largestIsland(pads: Pad[], tracks: Track[], vias: Via[], fills: Fill[]) {
	const parent = new Map<Conductor, Conductor>();

	function root(node: Conductor): Conductor {
		const next = parent.get(node);

		if (!next) return node;
		const top = root(next);
		parent.set(node, top);

		return top;
	}

	function join(a: Conductor, b: Conductor) {
		const first = root(a);
		const second = root(b);

		if (first !== second) parent.set(first, second);
	}

	// Treat vias as through-board, so they can touch copper on any layer.
	for (const fill of fills) {
		const inside = insideFill(fill.outline);

		for (const pad of pads) {
			if (!onLayer(pad, fill.layer)) continue;

			// Thermal spokes can enter at the middle of an edge and miss all four corners.
			const touches = pad.outline.some((a, i) => {
				const b = pad.outline[(i + 1) % pad.outline.length]!;

				return inside(a) || inside({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
			});

			if (touches || inside(pad)) join(fill, pad);
		}

		for (const via of vias) if (inside(via)) join(fill, via);

		for (const track of tracks) {
			if (track.layer === fill.layer && (inside(track.start) || inside(track.end)))
				join(fill, track);
		}
	}

	for (const via of vias) {
		for (const pad of pads) {
			if (segmentToPolygon(via, via, pad.outline) <= via.size / 2) join(via, pad);
		}

		for (const track of tracks) {
			if (pointToSegment(via, track.start, track.end) <= (via.size + track.width) / 2)
				join(via, track);
		}
	}

	for (const [i, track] of tracks.entries()) {
		const { layer, start, end, width } = track;

		for (const pad of pads) {
			if (onLayer(pad, layer) && segmentToPolygon(start, end, pad.outline) <= width / 2)
				join(track, pad);
		}

		for (let j = 0; j < i; j++) {
			const other = tracks[j]!;

			if (other.layer !== layer || root(track) === root(other)) continue;

			if (endpointTouches(track, other) || endpointTouches(other, track)) join(track, other);
		}
	}

	let largest: Pad[] = [];

	for (const island of Map.groupBy(pads, root).values()) {
		if (island.length > largest.length) largest = island;
	}

	return largest;
}

// Keep only the largest island per net so isolated groups can't count as one supply.
export function routedParts({ parts, copper }: Board) {
	const connected = new Set<Pad>();

	const padsByNet = Map.groupBy(
		parts.flatMap((part) => part.pads),
		(pad) => pad.net
	);

	const tracksByNet = Map.groupBy(copper.tracks, (track) => track.net);
	const viasByNet = Map.groupBy(copper.vias, (via) => via.net);
	const zonesByNet = Map.groupBy(copper.zones, (zone) => zone.net);

	for (const [net, pads] of padsByNet) {
		if (!net || pads.length < 2) continue;
		const tracks = tracksByNet.get(net)?.flatMap(segments) ?? [];
		const fills = zonesByNet.get(net)?.flatMap((zone) => zone.fills) ?? [];

		if (!tracks.length && !fills.length) continue;

		const island = largestIsland(pads, tracks, viasByNet.get(net) ?? [], fills);

		if (island.length < 2) continue;

		for (const pad of island) connected.add(pad);
	}

	return parts.map((part) => ({
		...part,
		pads: part.pads.map((pad) => (connected.has(pad) ? pad : { ...pad, net: '' }))
	}));
}
