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

		const hole = holes.find((pad) => {
			if (distance(pad, target) > 0.5) return false;

			const xs = pad.outline.map((point) => point.x);

			return Math.max(...xs) - Math.min(...xs) >= 2;
		});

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
			points: 3,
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

// A series coupling capacitor splits a leg across two nets.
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

function impedanceCreditMm(
	tracks: Track[],
	mates: Track[],
	stacks: Map<string, ReturnType<typeof outerStack>>,
	target: number
) {
	let credit = 0;

	for (const track of tracks) {
		const { start, end, layer } = track;
		const stack = stacks.get(layer);

		if (!stack || track.width <= 0) continue;

		// IPC-2141 edge-coupled microstrip. Only the gap varies along a track.
		const { h, er, thickness } = stack;
		const effectiveWidth = 0.8 * track.width + thickness;
		const z0 = (87 / Math.sqrt(er + 1.41)) * Math.log((5.98 * h) / effectiveWidth);
		const length = trackLength(track);
		const steps = Math.ceil(length / 0.25);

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

			const gap = spacing - (track.width + mateWidth) / 2;

			if (spacing > 0.6 || gap <= 0 || mateWidth <= 0) continue;

			const ohms = 2 * z0 * (1 - 0.48 * Math.exp((-0.96 * gap) / h));
			credit += (length / steps) * falloff(Math.abs(ohms - target) / target, 0.1, 0.25);
		}
	}

	return credit;
}

const isPcie = ({ name }: Pair) => !name.startsWith('USB');

export function pairChecks(board: Board, pairs: Pair[]): Check[] {
	const byNet = Map.groupBy(board.copper.tracks, (track) => track.net);
	const tracks = (nets: string[]) => nets.flatMap((net) => byNet.get(net) ?? []);
	const length = (leg: Track[]) => leg.reduce((sum, track) => sum + trackLength(track), 0);

	const routed = pairs.filter(
		({ p, n }) => p.length && n.length && [...p, ...n].every((net) => byNet.has(net))
	);

	const nets = routed.filter(isPcie).flatMap(({ p, n }) => [...p, ...n]);
	const returns = nets.length && board.edges.length ? returnPaths(board, { nets }).nets : [];
	const stacks = new Map(['F.Cu', 'B.Cu'].map((layer) => [layer, outerStack(board, layer)]));
	let matched = 0;
	let impedance = 0;
	let grounded = 0;
	const skews = [];

	for (const pair of routed) {
		const { name, p, n } = pair;
		const plus = tracks(p);
		const minus = tracks(n);
		const pLength = length(plus);
		const nLength = length(minus);
		const total = pLength + nLength;

		if (!total) continue;

		const skew = Math.abs(pLength - nLength);
		skews.push(`${name} ${round(skew)}`);
		matched += falloff(skew, 0.15, 1.5);

		const target = name === 'REFCLK' ? 100 : isPcie(pair) ? 85 : 90;

		const credit =
			impedanceCreditMm(plus, minus, stacks, target) +
			impedanceCreditMm(minus, plus, stacks, target);

		impedance += Math.min(1, credit / total);

		if (!isPcie(pair)) continue;

		const legs = returns.filter(({ net }) => p.includes(net) || n.includes(net));
		const mm = legs.reduce((sum, leg) => sum + leg.mm, 0);

		if (mm) grounded += legs.reduce((sum, leg) => sum + leg.referencedMm, 0) / mm;
	}

	const mean = (sum: number, count = pairs.length) => (count ? sum / count : 0);
	const coverage = mean(grounded, pairs.filter(isPcie).length);

	return [
		{
			label: 'Differential trace length match',
			points: 3,
			share: mean(matched),
			detail: `P/N length differences in mm: ${skews.join(', ') || 'none'}. Full credit at 0.15 mm, zero at 1.5 mm.`
		},
		{
			label: 'Pair impedance',
			points: 4,
			share: mean(impedance),
			detail:
				'IPC-2141 estimates outer-layer impedance, not channel compliance. Targets: USB 90 Ω, PCIe data 85 Ω, REFCLK 100 Ω. Full credit within 10%, zero at 25% error. Inner-layer and unpaired traces score zero.'
		},
		{
			label: 'Ground under PCIe data and clock pairs',
			points: 1,
			share: coverage,
			detail: `On average, ${round(100 * coverage)}% of each pair's trace length runs over adjacent ground. Missing pairs count as zero.`
		}
	];
}
