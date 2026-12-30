import type { Board, Footprint, Track } from '../../board.ts';
import { falloff } from '../../checks.ts';
import {
	distance,
	frame,
	pointToSegment,
	round,
	segmentToPolygon,
	trackLength
} from '../../geometry.ts';
import { returnPaths } from '../../return-path.ts';
import type { Check } from '../../rubric.ts';

export function retention(board: Board, socket: Footprint | undefined): Check[] {
	// Socket origins vary, so measure from pin 1.
	const pin = socket?.pads.find((pad) => pad.number === '1');
	const fromPin = socket && pin && frame(pin, socket.rotation);
	const sizes = [30, 42, 60, 80];

	const holes = board.footprints.flatMap((part) =>
		part.pads.filter((pad) => pad.type.endsWith('thru_hole'))
	);

	const found = sizes.flatMap((length) => {
		if (!fromPin) return [];

		const target = fromPin({ x: 9.25, y: length + 3.525 });

		const hole = holes.find(
			(pad) =>
				distance(pad, target) <= 0.5 &&
				Math.max(...pad.outline.map((p) => p.x)) - Math.min(...pad.outline.map((p) => p.x)) >= 2
		);

		return hole ? [{ length, hole }] : [];
	});

	const clear = found.filter(
		({ hole }) =>
			!board.parts.some(
				(part) =>
					!part.pads.includes(hole) &&
					part.pads.some((pad) => pad.number && segmentToPolygon(hole, hole, pad.outline) < 2.25)
			)
	);

	return [
		{
			label: 'M.2 retention hole positions',
			points: 4,
			share: found.length / sizes.length,
			detail: `${found.length}/${sizes.length} within 0.5 mm: ${found.map(({ length }) => `22${length}`).join(', ') || 'none'}. Minimum pad span 2 mm, drill diameter unknown.`
		},
		{
			label: 'M.2 fastener clearance',
			points: 2,
			share: clear.length / sizes.length,
			detail: `${clear.length}/${sizes.length} seats clear of other component pads within 2.25 mm on both sides. Hardware height not checked.`
		}
	];
}

// Each leg includes both nets of a series coupling capacitor.
export type Pair = { name: string; p: string[]; n: string[] };

function outerStack(board: Board, layer: string) {
	const { stackup } = board.copper;
	const index = stackup.findIndex((entry) => entry.name === layer && entry.type === 'copper');
	const thickness = stackup[index]?.thickness;

	if (!thickness || thickness < 0) return;

	const step = layer === 'F.Cu' ? 1 : -1;
	let h = 0;
	let weightedEr = 0;

	for (let i = index + step; stackup[i]; i += step) {
		const entry = stackup[i]!;

		if (entry.type === 'copper') {
			return h > 0 ? { thickness, h, er: weightedEr / h } : undefined;
		}

		if (!(entry.thickness > 0 && entry.epsilonR > 1)) return;

		h += entry.thickness;
		weightedEr += entry.thickness * entry.epsilonR;
	}
}

function sampleLeg(
	tracks: Track[],
	mates: Track[],
	stacks: Map<string, ReturnType<typeof outerStack>>,
	target: number
) {
	let adjacent = 0;
	let impedance = 0;

	for (const track of tracks) {
		const { start, end, layer } = track;
		const length = trackLength(track);
		const steps = Math.ceil(length / 0.25);
		const stack = stacks.get(layer);

		for (let i = 0; i < steps; i++) {
			const t = (i + 0.5) / steps;
			const at = { x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) };

			let spacing = Infinity;
			let mateWidth = 0;

			for (const mate of mates) {
				if (mate.layer !== layer) continue;

				const d = pointToSegment(at, mate.start, mate.end);

				if (d < spacing) {
					spacing = d;
					mateWidth = mate.width;
				}
			}

			if (spacing > 0.6) continue;

			adjacent += length / steps;

			const gap = spacing - (track.width + mateWidth) / 2;

			if (!stack || gap <= 0 || track.width <= 0 || mateWidth <= 0) continue;

			// IPC-2141 edge-coupled microstrip, evaluated separately along each leg.
			const { h, er, thickness } = stack;
			const effectiveWidth = 0.8 * track.width + thickness;
			const z0 = (87 / Math.sqrt(er + 1.41)) * Math.log((5.98 * h) / effectiveWidth);
			const ohms = 2 * z0 * (1 - 0.48 * Math.exp((-0.96 * gap) / h));
			impedance += (length / steps) * falloff(Math.abs(ohms - target) / target, 0.1, 0.25);
		}
	}

	return { adjacent, impedance };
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
	const stacks = new Map(['F.Cu', 'B.Cu'].map((layer) => [layer, outerStack(board, layer)]));
	let matched = 0;
	let adjacent = 0;
	let impedance = 0;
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
		const target = name.startsWith('USB') ? 90 : 85;
		const plus = sampleLeg(a, b, stacks, target);
		const minus = sampleLeg(b, a, stacks, target);
		adjacent += Math.min(1, (plus.adjacent + minus.adjacent) / total);
		impedance += Math.min(1, (plus.impedance + minus.impedance) / total);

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
			label: 'Pair impedance',
			points: 5,
			share: mean(impedance),
			detail:
				'IPC-2141 estimate from saved outer stackup and sampled trace widths and gaps. USB 90 Ω, PCIe including REFCLK 85 Ω. Full credit within 10%, zero at 25% error. Missing or unpaired geometry scores zero.'
		},
		{
			label: 'Ground under differential pairs',
			points: 2,
			share: coverage,
			detail: `On average, ${round(100 * coverage)}% of each pair's trace length runs over adjacent ground. Missing pairs count as zero.`
		}
	];
}
