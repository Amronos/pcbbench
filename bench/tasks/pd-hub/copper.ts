import type { Board, Footprint, Pad, Point } from '../../board.ts';
import {
	arcThrough,
	boundingBox,
	distance,
	frame,
	pointToSegment,
	segmentToPolygon
} from '../../geometry.ts';
import { terminals } from '../../netlist.ts';

type Stroke = { start: Point; end: Point; radius: number };

type Conductor = { layers: string[]; outline: Point[] } | { layers: string[]; stroke: Stroke };

function bounds(piece: Conductor) {
	const [lo, , hi] = boundingBox(
		'outline' in piece ? piece.outline : [piece.stroke.start, piece.stroke.end]
	);

	const r = 'stroke' in piece ? piece.stroke.radius : 0;

	return { left: lo!.x - r, right: hi!.x + r, top: lo!.y - r, bottom: hi!.y + r };
}

// Filled planes have thousands of edges. Only test distances on edges whose
// bounds reach the stroke, counting ray crossings for containment in the same pass.
function hits({ start, end, radius }: Stroke, outline: Point[]) {
	const left = Math.min(start.x, end.x) - radius;
	const right = Math.max(start.x, end.x) + radius;
	const top = Math.min(start.y, end.y) - radius;
	const bottom = Math.max(start.y, end.y) + radius;
	let inside = false;

	for (const [i, a] of outline.entries()) {
		const b = outline[(i + 1) % outline.length]!;

		if (
			a.y > start.y !== b.y > start.y &&
			start.x < a.x + ((start.y - a.y) * (b.x - a.x)) / (b.y - a.y)
		)
			inside = !inside;

		if (
			Math.max(a.x, b.x) < left ||
			Math.min(a.x, b.x) > right ||
			Math.max(a.y, b.y) < top ||
			Math.min(a.y, b.y) > bottom
		)
			continue;

		if (
			start === end
				? pointToSegment(start, a, b) <= radius
				: segmentToPolygon(start, end, [a, b]) <= radius
		)
			return true;
	}

	return inside;
}

function touches(a: Conductor, b: Conductor): boolean {
	if (
		!a.layers.includes('*.Cu') &&
		!b.layers.includes('*.Cu') &&
		!a.layers.some((l) => b.layers.includes(l))
	)
		return false;

	if ('outline' in a) {
		if ('stroke' in b) return touches(b, a);

		if (a.outline.length < b.outline.length) return touches(b, a);
		const p = a.outline[0]!;

		return (
			hits({ start: p, end: p, radius: 0 }, b.outline) ||
			b.outline.some((start, i) =>
				hits({ start, end: b.outline[(i + 1) % b.outline.length]!, radius: 0 }, a.outline)
			)
		);
	}

	const { start, end, radius } = a.stroke;

	if ('outline' in b) return hits(a.stroke, b.outline);
	const other = b.stroke;

	return segmentToPolygon(start, end, [other.start, other.end]) <= radius + other.radius;
}

// The parser retains only the anchor of custom pads. These are the filled
// polygons in the RNH0030A footprint, excluding the 0.033 mm edge stroke.
function muxOutlines(parts: Footprint[]) {
	const outlines = new Map<Pad, Point[]>();

	const corner = [
		{ x: -0.0835, y: -0.3585 },
		{ x: -0.073835, y: -0.3585 },
		{ x: 0.0835, y: -0.201165 },
		{ x: 0.0835, y: 0.3585 },
		{ x: -0.0835, y: 0.3585 }
	];

	for (const fp of parts) {
		if (fp.side !== 'top' || !fp.libId.startsWith('Package_DFN_QFN:Texas_RNH0030A_')) continue;

		for (const pad of fp.pads) {
			if (pad.number !== '15' && pad.number !== '16') continue;

			if (Math.abs(distance(pad.outline[0]!, pad.outline[1]!) - 0.081913) > 1e-6) continue;
			const polygon = pad.number === '15' ? corner : corner.map(({ x, y }) => ({ x: y, y: x }));
			outlines.set(pad, polygon.map(frame(pad, fp.rotation)));
		}
	}

	return outlines;
}

// One graph per net. Each filled island is separate, and a layer change needs
// a plated pad or via. The board parser doesn't distinguish blind vias.
export function copperRoutes(board: Board) {
	const outlines = muxOutlines(board.parts);
	const pads = Map.groupBy(board.parts.flatMap(terminals), (p) => p.net);
	const tracks = Map.groupBy(board.copper.tracks, (t) => t.net);
	const vias = Map.groupBy(board.copper.vias, (v) => v.net);
	const zones = Map.groupBy(board.copper.zones, (z) => z.net);

	function graph(net: string) {
		const ends = pads.get(net) ?? [];
		const holes = vias.get(net) ?? [];

		const conductors: Conductor[] = [
			...ends.map((p) => ({
				outline: outlines.get(p) ?? p.outline,
				layers: p.layers.filter((l) => l.endsWith('.Cu'))
			})),
			...holes.map((v) => ({ layers: ['*.Cu'], stroke: { start: v, end: v, radius: v.size / 2 } })),
			...(zones.get(net) ?? []).flatMap((z) =>
				z.fills
					.filter((f) => f.outline.length >= 3)
					.map((f) => ({ layers: [f.layer], outline: f.outline }))
			)
		];

		const widths = new Map<number, number>();

		for (const { start, mid, end, layer, width } of tracks.get(net) ?? []) {
			const points = mid ? arcThrough(start, mid, end) : [start, end];

			for (const [i, a] of points.slice(0, -1).entries()) {
				widths.set(conductors.length, width);
				conductors.push({
					layers: [layer],
					stroke: { start: a, end: points[i + 1]!, radius: width / 2 }
				});
			}
		}

		const links = conductors.map(() => new Set<number>());
		const boxes = conductors.map(bounds);

		for (const [i, piece] of conductors.entries()) {
			const a = boxes[i]!;

			for (let j = 0; j < i; j++) {
				const b = boxes[j]!;

				if (a.left > b.right || b.left > a.right || a.top > b.bottom || b.top > a.bottom) continue;

				if (!touches(piece, conductors[j]!)) continue;
				links[i]!.add(j);
				links[j]!.add(i);
			}
		}

		function reach(from: Pad[], minimum = 0, omit = -1) {
			const seen = new Set(from.map((p) => ends.indexOf(p)));

			for (const i of seen)
				for (const j of links[i]!)
					if (j !== omit && (widths.get(j) ?? Infinity) >= minimum) seen.add(j);

			return seen;
		}

		// Test the trunk between power terminals, not the fine traces to sense inputs.
		function trunk(a: Footprint, b: Footprint, minimum: number, redundant: boolean) {
			const from = ends.filter((p) => a.pads.includes(p));
			const to = ends.filter((p) => b.pads.includes(p));

			const connects = (omit?: number) => {
				const seen = reach(from, minimum, omit);

				return to.some((p) => seen.has(ends.indexOf(p)));
			};

			return connects() && (!redundant || holes.every((_, i) => connects(ends.length + i)));
		}

		const seen = reach(ends.slice(0, 1));
		const complete = ends.length >= 2 && ends.every((_, i) => seen.has(i));

		// A lone pad may be a marginal contact. A mid-route break leaves
		// separate pieces of track, each attached to a terminal.
		function signalStatus() {
			if (complete) {
				return widths.size > 0 && [...widths.keys()].every((i) => seen.has(i))
					? 'routed'
					: 'unverified';
			}

			if (ends.length < 2) return 'unverified';

			if (conductors.length === ends.length) return 'open';

			const visited = new Set<number>();
			let routed = false;

			for (const [i, pad] of ends.entries()) {
				if (visited.has(i)) continue;
				const component = i === 0 ? seen : reach([pad]);

				for (const j of component) visited.add(j);

				if (![...component].some((j) => widths.has(j))) continue;

				if (routed) return 'open';
				routed = true;
			}

			return 'unverified';
		}

		return { trunk, complete, signalStatus };
	}

	const graphs = new Map<string, ReturnType<typeof graph>>();

	function route(net: string) {
		if (!graphs.has(net)) graphs.set(net, graph(net));

		return graphs.get(net)!;
	}

	const connected = (net: string) => Boolean(net) && route(net).complete;

	return { connected, route, tracks, vias };
}

export type Routes = ReturnType<typeof copperRoutes>;
