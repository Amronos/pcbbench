import type { Board, Footprint, Track } from '../../board.ts';
import { falloff } from '../../checks.ts';
import { distance, frame, pointToSegment, round, trackLength } from '../../geometry.ts';
import { returnPaths } from '../../return-path.ts';
import type { Check } from '../../rubric.ts';

export function retention(board: Board, socket: Footprint | undefined): Check {
	// Socket origins vary, so measure from pin 1.
	const pin = socket?.pads.find((pad) => pad.number === '1');
	const fromPin = socket && pin && frame(pin, socket.rotation);
	const sizes = [30, 42, 60, 80];

	const holes = board.footprints.flatMap((part) =>
		part.pads.filter((pad) => pad.type.endsWith('thru_hole'))
	);

	const found = sizes.filter((length) => {
		if (!fromPin) return false;

		const target = fromPin({ x: 9.25, y: length + 3.525 });

		return holes.some((hole) => distance(hole, target) <= 0.5);
	});

	return {
		label: 'M.2 retention hole positions',
		points: 5,
		share: found.length / sizes.length,
		detail: `${found.length}/${sizes.length} within 0.5 mm: ${found.map((n) => `22${n}`).join(', ') || 'none'}. Screw and spacer fit not checked.`
	};
}

// Each leg includes both nets of a series coupling capacitor.
export type Pair = { name: string; p: string[]; n: string[] };

function adjacentLength(tracks: Track[], mates: Track[]) {
	let mm = 0;

	for (const track of tracks) {
		const { start, end, layer } = track;
		const length = trackLength(track);
		const steps = Math.ceil(length / 0.25);

		for (let i = 0; i < steps; i++) {
			const t = (i + 0.5) / steps;
			const at = { x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) };

			if (
				mates.some(
					(mate) => mate.layer === layer && pointToSegment(at, mate.start, mate.end) <= 0.6
				)
			) {
				mm += length / steps;
			}
		}
	}

	return mm;
}

export function pairChecks(board: Board, pairs: Pair[]): Check[] {
	const byNet = Map.groupBy(board.copper.tracks, (track) => track.net);
	const tracks = (nets: string[]) => nets.flatMap((net) => byNet.get(net) ?? []);
	const length = (leg: Track[]) => leg.reduce((sum, track) => sum + trackLength(track), 0);

	const routed = pairs.filter(
		({ p, n }) => p.length && n.length && [...p, ...n].every((net) => byNet.has(net))
	);

	const nets = routed.flatMap(({ p, n }) => [...p, ...n]);
	const returns = nets.length && board.edges.length ? returnPaths(board, { nets }).nets : [];
	let matched = 0;
	let adjacent = 0;
	let grounded = 0;
	const skews = [];

	for (const { name, p, n } of routed) {
		const a = tracks(p);
		const b = tracks(n);
		const pLength = length(a);
		const nLength = length(b);
		const total = pLength + nLength;

		if (!total) continue;

		const skew = Math.abs(pLength - nLength);
		skews.push(`${name} ${round(skew)}`);
		matched += falloff(skew, 0.15, 1.5);
		adjacent += Math.min(1, (adjacentLength(a, b) + adjacentLength(b, a)) / total);

		const legs = returns.filter(({ net }) => p.includes(net) || n.includes(net));
		const mm = legs.reduce((sum, leg) => sum + leg.mm, 0);

		if (mm) grounded += legs.reduce((sum, leg) => sum + leg.referencedMm, 0) / mm;
	}

	const mean = (sum: number) => (pairs.length ? sum / pairs.length : 0);
	const proximity = mean(adjacent);
	const coverage = mean(grounded);

	return [
		{
			label: 'Differential trace length match',
			points: 4,
			share: mean(matched),
			detail: `P/N length differences in mm: ${skews.join(', ') || 'none'}. Full credit at 0.15 mm, zero at 1.5 mm.`
		},
		{
			label: 'Pair proximity',
			points: 2,
			share: proximity,
			detail: `On average, ${round(100 * proximity)}% of each pair's trace length is within 0.6 mm of its mate on the same layer. This does not measure impedance.`
		},
		{
			label: 'Ground under differential pairs',
			points: 2,
			share: coverage,
			detail: `On average, ${round(100 * coverage)}% of each pair's trace length runs over adjacent ground. Missing pairs count as zero.`
		}
	];
}
