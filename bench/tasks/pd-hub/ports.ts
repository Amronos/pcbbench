import type { Footprint } from '../../board.ts';
import { isGround, isTwoTerminal, onNet, otherNet } from '../../netlist.ts';

export const part = (fp: Footprint, pattern: RegExp) => pattern.test(fp.mpn || fp.value);

export const net = (fp: Footprint, pin: number | string) => {
	const name = fp.pads.find((pad) => pad.number === String(pin))?.net ?? '';

	return isGround(name) || /^unconnected/i.test(name) ? '' : name;
};

export const pins = (fp: Footprint, numbers: (number | string)[]) => numbers.map((n) => net(fp, n));

export const distinct = (nets: string[]) =>
	nets.every(Boolean) && new Set(nets).size === nets.length;

// Upstream first. Each row gives the first D, TX and RX pads, then the optional orientation pin.
const usb7206 = [
	[89, 91, 94],
	[5, 7, 10],
	[14, 16, 19],
	[27, 29, 32],
	[34, 36, 39]
];

const q7 = [
	[55, 49, 52],
	[9, 3, 6],
	[18, 12, 15],
	[22, 25, 28],
	[37, 31, 34]
];

const q8 = [
	[65, 55, 60, 68],
	[11, 1, 6, 70],
	[20, 14, 17],
	[24, 27, 30],
	[43, 33, 38, 73]
];

export function hubPins(hub: Footprint) {
	if (part(hub, /^USB7206/i)) return { ports: usb7206, clock: 98, reset: 1, config: [21, 22, 23] };

	if (part(hub, /^VL822[- ]?Q8/i))
		return { ports: q8, clock: 51, reset: 78, config: [79, 80, 81, 82] };

	return { ports: q7, clock: 45, reset: 68, config: [69, 70, 71, 72] };
}

export const typeC = (fp: Footprint) => fp.pads.some((p) => p.number === 'A5');
export const vbus = (fp: Footprint) => net(fp, typeC(fp) ? 'A9' : 1);
export const usb2 = (fp: Footprint) => pins(fp, typeC(fp) ? ['A6', 'A7'] : [3, 2]);

const pair = (fp: Footprint, start: number) => pins(fp, [start, start + 1]);

// Polarity inversion is allowed. Each conductor must reach a different pad of
// the destination pair, directly or through a series capacitor.
function link(parts: Footprint[], from: string[], to: string[]) {
	if (!distinct(from) || !distinct(to)) return;

	const paths = from.map((n) => {
		if (to.includes(n)) return [n];

		const cap = parts.find(
			(p) => isTwoTerminal(p, 'C') && onNet(p, n) && to.includes(otherNet(p, n))
		);

		return cap ? [n, otherNet(cap, n)] : [];
	});

	if (distinct(paths.map((path) => path.at(-1) ?? ''))) return paths;
}

export type Lane = { tx: boolean; paths: string[][] };

function socketPairs(reversible: boolean, tx: boolean) {
	if (!reversible) return [tx ? ['8', '9'] : ['5', '6']];

	return tx
		? [
				['A2', 'A3'],
				['B2', 'B3']
			]
		: [
				['B10', 'B11'],
				['A10', 'A11']
			];
}

function muxRoute(parts: Footprint[], source: string[], mux: Footprint, integrated: boolean) {
	const common = integrated ? [6, 9] : [3, 7];
	const outputs = integrated ? [16, 20] : [14, 18];

	for (const [channel, pin] of common.entries()) {
		const trunk = link(parts, source, pair(mux, pin));

		if (trunk) return { trunk, branches: outputs.map((n) => n - 2 * channel) };
	}
}

export function lanes(parts: Footprint[], hub: Footprint, port: number[], jack: Footprint) {
	const reversible = typeC(jack);
	const external = reversible && !port[3];

	const mux = external
		? parts.find(
				(p) =>
					part(p, /^HD3SS32(12|20)/i) &&
					[3, 6, 7, 9].some((n) => link(parts, pair(hub, port[2]!), pair(p, n)))
			)
		: undefined;

	const integrated = mux && part(mux, /^HD3SS3220/i) ? mux : undefined;
	const results: Lane[] = [];

	for (const tx of [true, false]) {
		const start = port[tx ? 1 : 2]!;
		const route = mux ? muxRoute(parts, pair(hub, start), mux, Boolean(integrated)) : undefined;

		if (external && !route) continue;
		const branches = new Set(route?.branches ?? [start, start + 2]);

		for (const socket of socketPairs(reversible, tx)) {
			const ends = pins(jack, socket);

			for (const branch of branches) {
				const paths = link(parts, ends, pair(mux ?? hub, branch));

				if (!paths) continue;
				branches.delete(branch);
				results.push({ tx, paths: route ? [...paths, ...route.trunk] : paths });
				break;
			}
		}
	}

	return { results, selector: mux ? net(mux, 9) : net(hub, port[3]!), integrated };
}
