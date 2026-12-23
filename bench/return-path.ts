import { Record } from 'effect';
import type { Board, Point } from './board.ts';
import { distance, round, segmentToPolygon } from './geometry.ts';
import { depth, samples } from './layout-checks.ts';
import { isGround } from './netlist.ts';

const CELL_MM = 0.1;

// TI SPRAAR7J, High-Speed Interface Layout Guidelines, 2.4: where a signal changes ground planes, place stitching
// vias "within 200 mils (center-to-center, closer is better) of the signal transition vias".
const STITCH_MAX_MM = 5.08;

// The return current's extra path, out to a stitching via at TI's limit and back.
export const RETURN_DETOUR_FULL_MM = 2 * STITCH_MAX_MM;
export const RETURN_DETOUR_ZERO_MM = 2 * RETURN_DETOUR_FULL_MM;

// The plane clearance around a via leaves about this much of each track leaving it without ground under it,
// and ground under less than this much of a track, such as a sliver it crosses, doesn't carry its return.
const SHORT_MM = 1;

type Grid = { left: number; top: number; columns: number; rows: number };

const cellAt = ({ left, top, columns, rows }: Grid, { x, y }: Point) => {
	const [column, row] = [Math.floor((x - left) / CELL_MM), Math.floor((y - top) / CELL_MM)];

	return column >= 0 && column < columns && row >= 0 && row < rows ? row * columns + column : -1;
};

// Marks the cells whose centers fall inside the polygon, row by row.
function polygon({ left, top, columns, rows }: Grid, mask: Uint8Array, outline: Point[]) {
	const first = Math.max(
		0,
		Math.ceil((Math.min(...outline.map((p) => p.y)) - top) / CELL_MM - 0.5)
	);

	const crossings: number[][] = [];

	outline.forEach((a, i) => {
		const b = outline[(i + 1) % outline.length]!;
		const [low, high] = a.y < b.y ? [a, b] : [b, a];
		const last = Math.min(rows - 1, Math.ceil((high.y - top) / CELL_MM - 0.5) - 1);

		for (let row = Math.max(first, Math.ceil((low.y - top) / CELL_MM - 0.5)); row <= last; row++) {
			const y = top + (row + 0.5) * CELL_MM;

			(crossings[row - first] ??= []).push(
				low.x + ((y - low.y) * (high.x - low.x)) / (high.y - low.y)
			);
		}
	});

	crossings.forEach((xs, offset) => {
		const start = (first + offset) * columns;

		xs.sort((a, b) => a - b);

		for (let i = 0; i + 1 < xs.length; i += 2) {
			const from = Math.max(0, Math.ceil((xs[i]! - left) / CELL_MM - 0.5));
			const to = Math.min(columns, Math.ceil((xs[i + 1]! - left) / CELL_MM - 0.5));

			if (to > from) mask.fill(1, start + from, start + to);
		}
	});
}

function disc(grid: Grid, mask: Uint8Array, center: Point, radius: number) {
	mask[cellAt(grid, center)] = 1;

	for (let dy = -radius; dy <= radius; dy += CELL_MM)
		for (let dx = -radius; dx <= radius; dx += CELL_MM)
			if (dx * dx + dy * dy <= radius * radius)
				mask[cellAt(grid, { x: center.x + dx, y: center.y + dy })] = 1;
}

// Ground copper on each layer, as the cells whose centers it covers, and the cells where ground vias
// and through-hole pads join every layer.
function groundCopper({ copper, footprints }: Board, layers: string[]) {
	const fills = copper.zones.filter((zone) => isGround(zone.net)).flatMap((zone) => zone.fills);
	const tracks = copper.tracks.filter((track) => isGround(track.net));
	const vias = copper.vias.filter((via) => isGround(via.net));
	const pads = footprints.flatMap((footprint) => footprint.pads).filter((pad) => isGround(pad.net));

	const bounds = [
		...fills.flatMap((fill) => fill.outline),
		...copper.tracks.flatMap((track) => [track.start, track.end])
	].reduce(
		(box, { x, y }) => ({
			left: Math.min(box.left, x - 1),
			top: Math.min(box.top, y - 1),
			right: Math.max(box.right, x + 1),
			bottom: Math.max(box.bottom, y + 1)
		}),
		{ left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
	);

	const grid: Grid = {
		left: bounds.left,
		top: bounds.top,
		columns: Math.ceil((bounds.right - bounds.left) / CELL_MM),
		rows: Math.ceil((bounds.bottom - bounds.top) / CELL_MM)
	};

	const masks = layers.map(() => new Uint8Array(grid.columns * grid.rows));
	const joins = new Uint8Array(grid.columns * grid.rows);

	const on = (layer: string) =>
		layer === '*.Cu' ? masks : masks.filter((_, i) => layers[i] === layer);

	for (const fill of fills) for (const mask of on(fill.layer)) polygon(grid, mask, fill.outline);

	for (const track of tracks)
		for (const mask of on(track.layer))
			for (const sample of samples(track)) disc(grid, mask, sample, track.width / 2);

	for (const via of vias) {
		for (const mask of masks) disc(grid, mask, via, via.size / 2);
		joins[cellAt(grid, via)] = 1;
	}

	for (const pad of pads) {
		for (const layer of pad.layers) for (const mask of on(layer)) polygon(grid, mask, pad.outline);

		if (pad.type === 'thru_hole') joins[cellAt(grid, pad)] = 1;
	}

	return { grid, masks, joins };
}

type Ground = ReturnType<typeof groundCopper>;

// Grid distance with diagonal steps, so a straight run over solid copper has no detour.
const octile = (columns: number, a: number, b: number) => {
	const dx = Math.abs((a % columns) - (b % columns));
	const dy = Math.abs(Math.floor(a / columns) - Math.floor(b / columns));

	return (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)) * CELL_MM;
};

const NEIGHBORS = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1]
] as const;

type Stop = { cell: number; layers: number[] };

// A* over ground copper from one stop to another, giving up once every path left is longer than the limit.
function groundPathMm({ grid, masks, joins }: Ground, from: Stop, to: Stop, limit: number) {
	const { columns, rows } = grid;
	const cells = columns * rows;
	const best = new Map<number, number>();
	const heap: [estimate: number, cost: number, state: number][] = [];

	const swap = (i: number, j: number) => {
		[heap[i], heap[j]] = [heap[j]!, heap[i]!];
	};

	const push = (state: number, cost: number) => {
		if (cost >= (best.get(state) ?? Infinity)) return;
		best.set(state, cost);
		heap.push([cost + octile(columns, state % cells, to.cell), cost, state]);

		for (let i = heap.length - 1; i > 0 && heap[(i - 1) >> 1]![0] > heap[i]![0]; i = (i - 1) >> 1)
			swap(i, (i - 1) >> 1);
	};

	const pop = () => {
		const top = heap[0]!;
		const last = heap.pop()!;

		if (!heap.length) return top;
		heap[0] = last;

		for (let i = 0; ;) {
			const least = [i, 2 * i + 1, 2 * i + 2]
				.filter((j) => j < heap.length)
				.reduce((a, b) => (heap[b]![0] < heap[a]![0] ? b : a));

			if (least === i) return top;
			swap(i, least);
			i = least;
		}
	};

	for (const layer of from.layers) push(layer * cells + from.cell, 0);

	while (heap.length) {
		const [estimate, cost, state] = pop();

		if (estimate > limit) break;

		if (cost > best.get(state)!) continue;
		const [layer, cell] = [Math.floor(state / cells), state % cells];

		if (cell === to.cell && to.layers.includes(layer)) return cost;

		if (joins[cell])
			masks.forEach((mask, other) => {
				if (mask[cell]) push(other * cells + cell, cost);
			});

		const [column, row] = [cell % columns, Math.floor(cell / columns)];

		for (const [dx, dy] of NEIGHBORS) {
			const [c, r] = [column + dx, row + dy];

			if (c >= 0 && c < columns && r >= 0 && r < rows && masks[layer]![r * columns + c])
				push(layer * cells + r * columns + c, cost + (dx && dy ? Math.SQRT2 : 1) * CELL_MM);
		}
	}

	return Infinity;
}

type Sample = Point & { mm: number; layer: string; width: number; refs: number[] };

// One net's tracks as samples, linked along each track and wherever junctions, pads and vias join them.
function netGraph(
	{ copper, footprints }: Board,
	net: string,
	refs: (at: Point, layer: string) => number[]
) {
	const nodes: (Sample & { track: number })[] = [];
	const links: Set<number>[] = [];
	const ends: { point: Point; layer: string; width: number; node: number; track: number }[] = [];

	const link = (a: number, b: number) => {
		if (a === b) return;
		links[a]!.add(b);
		links[b]!.add(a);
	};

	copper.tracks
		.filter((track) => track.net === net)
		.forEach((track, t) => {
			const first = nodes.length;
			const { layer, width } = track;

			for (const sample of samples(track)) {
				nodes.push({ ...sample, layer, width, refs: refs(sample, layer), track: t });
				links.push(new Set());

				if (nodes.length - 1 > first) link(nodes.length - 2, nodes.length - 1);
			}

			ends.push(
				{ point: track.start, layer, width, node: first, track: t },
				{ point: track.end, layer, width, node: nodes.length - 1, track: t }
			);
		});

	for (const end of ends)
		nodes.forEach((node, n) => {
			if (
				node.track !== end.track &&
				node.layer === end.layer &&
				distance(node, end.point) <= Math.max(node.width, end.width) / 2
			)
				link(end.node, n);
		});

	const join = (members: typeof ends) =>
		members.forEach((a) => members.forEach((b) => link(a.node, b.node)));

	for (const via of copper.vias)
		if (via.net === net) join(ends.filter((end) => distance(end.point, via) <= via.size / 2));

	for (const pad of footprints.flatMap((footprint) => footprint.pads))
		if (pad.net === net)
			join(
				ends.filter(
					(end) =>
						(pad.layers.includes('*.Cu') || pad.layers.includes(end.layer)) &&
						segmentToPolygon(end.point, end.point, pad.outline) <= end.width / 2
				)
			);

	return { nodes, links };
}

export type NetReturn = {
	net: string;
	mm: number;
	referencedMm: number;
	// The longest extra path the return current takes around a gap in the ground under the net, or
	// between ground planes where the net changes layer. Infinite when there's no ground path in reach.
	detour: { mm: number; at: Point } | null;
};

// How closely each net's return current can follow it on ground copper on the layers next to it.
export function returnPaths<K extends string>(board: Board, buses: Record<K, readonly string[]>) {
	const stack = board.copperLayers.toSorted((a, b) => depth(a) - depth(b));
	const ground = groundCopper(board, stack);

	const refs = (point: Point, layer: string) => {
		const [index, cell] = [stack.indexOf(layer), cellAt(ground.grid, point)];

		return [index - 1, index + 1].filter((neighbor) => ground.masks[neighbor]?.[cell]);
	};

	const stop = (sample: Sample): Stop => ({
		cell: cellAt(ground.grid, sample),
		layers: sample.refs
	});

	const detour = (a: Sample, b: Sample) => {
		const [from, to] = [stop(a), stop(b)];
		const direct = octile(ground.grid.columns, from.cell, to.cell);

		return groundPathMm(ground, from, to, direct + RETURN_DETOUR_ZERO_MM) - direct;
	};

	const measure = (net: string): NetReturn[] => {
		const { nodes, links } = netGraph(board, net, refs);

		if (!nodes.length) return [];

		const shareGround = (a: number, b: number) =>
			nodes[a]!.refs.some((l) => nodes[b]!.refs.includes(l));

		const runs = new Set<number>();

		nodes.forEach((node, start) => {
			if (!node.refs.length || runs.has(start)) return;
			const run = new Set([start]);

			for (const n of run) for (const next of links[n]!) if (shareGround(n, next)) run.add(next);

			for (const n of run) runs.add(n);

			if ([...run].reduce((total, n) => total + nodes[n]!.mm, 0) < SHORT_MM)
				for (const n of run) nodes[n]!.refs = [];
		});

		const referenced = (n: number) => nodes[n]!.refs.length > 0;
		const pairs = new Map<string, [number, number]>();
		const pair = (a: number, b: number) => pairs.set(`${Math.min(a, b)} ${Math.max(a, b)}`, [a, b]);
		const seen = new Set<number>();

		// Samples over the same ground on either side of a stretch without it, which the return current
		// crosses around the gap. Stretches that end over other ground only count against coverage.
		nodes.forEach((_, start) => {
			if (referenced(start) || seen.has(start)) return;
			const gap = new Set([start]);
			const sides = new Set<number>();

			for (const n of gap) for (const next of links[n]!) (referenced(next) ? sides : gap).add(next);

			for (const n of gap) seen.add(n);
			[...sides].forEach((a, i, all) =>
				all.slice(i + 1).forEach((b) => {
					if (shareGround(a, b)) pair(a, b);
				})
			);
		});

		// The nearest samples over ground on each layer a via joins, where the return current changes planes.
		for (const via of board.copper.vias.filter((candidate) => candidate.net === net)) {
			const nearest = [
				...Map.groupBy(
					nodes
						.map((node, n) => ({ n, mm: distance(node, via), layer: node.layer }))
						.filter(({ n, mm }) => referenced(n) && mm <= via.size / 2 + SHORT_MM),
					({ layer }) => layer
				).values()
			].map((near) => near.reduce((a, b) => (b.mm < a.mm ? b : a)).n);

			nearest.forEach((a, i) =>
				nearest.slice(i + 1).forEach((b) => {
					if (!shareGround(a, b)) pair(a, b);
				})
			);
		}

		const worst = [...pairs.values()]
			.map(([a, b]) => ({ mm: detour(nodes[a]!, nodes[b]!), a: nodes[a]!, b: nodes[b]! }))
			.reduce<{ mm: number; a: Sample; b: Sample } | null>(
				(most, next) => (!most || next.mm > most.mm ? next : most),
				null
			);

		const sum = (keep: (node: Sample) => boolean) =>
			round(
				nodes.reduce((total, node) => total + (keep(node) ? node.mm : 0), 0),
				1
			);

		return [
			{
				net,
				mm: sum(() => true),
				referencedMm: sum((node) => node.refs.length > 0),
				detour:
					worst && worst.mm > 0
						? {
								mm: round(worst.mm, 1),
								at: { x: round((worst.a.x + worst.b.x) / 2), y: round((worst.a.y + worst.b.y) / 2) }
							}
						: null
			}
		];
	};

	return Record.map(buses, (nets) => nets.flatMap(measure));
}
