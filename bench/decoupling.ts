import type { Copper, Footprint, Point } from './board.ts';
import { distance, isInside, segmentToPolygon, trackLength } from './geometry.ts';
import { isGround, isTwoTerminal, rp2350Pin, terminals } from './netlist.ts';

type Pad = Footprint['pads'][number];

const mm = (value: number) => Number(value.toFixed(3));
const key = ({ x, y }: Point) => `${x},${y}`;
const contains = (pad: Pad, point: Point) => segmentToPolygon(point, point, pad.outline) < 1e-6;

// Stay on the pad layer. Only coincident track endpoints form junctions.
export function trace(pad: Pad, copper: Copper, target?: Pad) {
	const layer = pad.layers.find((name) => name.endsWith('.Cu'));
	const vias = copper.vias.filter((via) => via.net === pad.net);
	const viaCenters = new Set(vias.map(key));
	const edges = new Map<string, { to: Point; length: number }[]>();
	const pending: { point: Point; length: number; segments: number }[] = [];

	for (const track of copper.tracks) {
		if (track.net !== pad.net || track.layer !== layer) continue;

		const { start, end } = track;
		const length = trackLength(track);

		for (const [from, to] of [
			[start, end],
			[end, start]
		] as const) {
			const id = key(from);
			const neighbors = edges.get(id) ?? [];
			neighbors.push({ to, length });
			edges.set(id, neighbors);

			if (contains(pad, from)) pending.push({ point: from, length: 0, segments: 0 });
		}
	}

	for (const via of vias) {
		if (contains(pad, via)) pending.push({ point: via, length: 0, segments: 0 });
	}

	const seen = new Set<string>();
	let toVia = null;
	let toPin = null;

	while (pending.length) {
		pending.sort((a, b) => b.length - a.length);
		const { point, length, segments } = pending.pop()!;
		const id = key(point);

		if (seen.has(id)) continue;
		seen.add(id);

		if (viaCenters.has(id)) toVia ??= { mm: mm(length), segments, x: point.x, y: point.y };

		if (
			target?.net === pad.net &&
			layer &&
			target.layers.some((name) => name === layer) &&
			contains(target, point)
		) {
			toPin ??= { mm: mm(length), segments };
		}

		if (toVia && (!target || toPin)) break;

		for (const edge of edges.get(id) ?? []) {
			if (!seen.has(key(edge.to))) {
				pending.push({ point: edge.to, length: length + edge.length, segments: segments + 1 });
			}
		}
	}

	return {
		pad: pad.number,
		net: pad.net,
		layer,
		nearestViaMm: vias.length ? mm(Math.min(...vias.map((via) => distance(pad, via)))) : null,
		centerInFill: copper.zones.some(
			(zone) =>
				zone.net === pad.net &&
				zone.fills.some((fill) => fill.layer === layer && isInside(pad, fill.outline))
		),
		toVia,
		toPin
	};
}

export function diagnose(mcu: Footprint, parts: Footprint[], copper: Copper) {
	const candidates = parts
		.filter((part) => isTwoTerminal(part, 'C'))
		.flatMap((part) => {
			const pads = terminals(part);
			const ground = pads.find((pad) => isGround(pad.net));
			const supply = pads.find((pad) => pad.net && !isGround(pad.net));

			return ground && supply ? [{ part, ground, supply }] : [];
		});

	const pins = mcu.pads
		.filter((pin) => /VDD$|^VREG_VIN$/.test(rp2350Pin(pin)))
		.map((pin) => {
			const matches = candidates
				.filter(({ supply }) => supply.net === pin.net)
				.sort((a, b) => distance(pin, a.supply) - distance(pin, b.supply));

			const nearest = matches[0];

			return {
				pad: pin.number,
				pin: rp2350Pin(pin),
				net: pin.net,
				candidates: matches.length,
				capacitor: nearest
					? {
							ref: nearest.part.ref,
							value: nearest.part.value,
							side: nearest.part.side,
							supplyMm: mm(distance(pin, nearest.supply)),
							groundMm: mm(distance(pin, nearest.ground)),
							supply: trace(nearest.supply, copper, pin),
							ground: trace(nearest.ground, copper)
						}
					: null
			};
		});

	const selected = pins.flatMap((pin) => pin.capacitor ?? []);
	const distinct = [...new Map(selected.map((cap) => [cap.ref, cap])).values()];
	const returns = distinct.flatMap((cap) => cap.ground.toVia?.mm ?? []);

	return {
		mcu: mcu.ref,
		coverage: {
			pins: pins.length,
			matched: selected.length,
			supplyTraceToPin: selected.filter((cap) => cap.supply.toPin).length,
			distinct: distinct.length,
			groundTraceToVia: returns.length,
			maxGroundTraceToViaMm: returns.length ? Math.max(...returns) : null,
			groundCenterInFill: distinct.filter((cap) => cap.ground.centerInFill).length
		},
		pins
	};
}
