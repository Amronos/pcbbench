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

type Port = [usb2: number, tx: number, rx: number, orientation?: number];

// Upstream first. Each pair starts at the listed pad.
const usb7206: Port[] = [
	[89, 91, 94],
	[5, 7, 10],
	[14, 16, 19],
	[27, 29, 32],
	[34, 36, 39]
];

const q7: Port[] = [
	[55, 49, 52],
	[9, 3, 6],
	[18, 12, 15],
	[22, 25, 28],
	[37, 31, 34]
];

const q8: Port[] = [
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

type Pair = [string[], string[]];

export type Lane = { tx: boolean; face: number; bank: number; pairs: Pair[] };

// Polarity inversion is allowed. Each conductor must reach a different pad of
// the destination pair, directly or through a series capacitor.
function link(parts: Footprint[], from: string[], to: string[]): Pair | undefined {
	if (!distinct(from) || !distinct(to)) return;

	function path(n: string) {
		if (to.includes(n)) return [n];

		const cap = parts.find(
			(p) => isTwoTerminal(p, 'C') && onNet(p, n) && to.includes(otherNet(p, n))
		);

		return cap ? [n, otherNet(cap, n)] : [];
	}

	const paths: Pair = [path(from[0]!), path(from[1]!)];

	if (distinct(paths.map((leg) => leg.at(-1) ?? ''))) return paths;
}

const usbAPairs = { tx: [['8', '9']], rx: [['5', '6']] };

export function coupled(parts: Footprint[], lane: Lane) {
	const series = lane.pairs.filter((pair) => pair.some((leg) => leg.length > 1));

	if (!lane.tx) return !series.length;

	return (
		series.length === 1 &&
		series[0]!.every(
			([a, b]) =>
				!!a &&
				!!b &&
				parts.some(
					(p) =>
						isTwoTerminal(p, 'C') &&
						onNet(p, a) &&
						onNet(p, b) &&
						/^(?:(?:100|150|220)\s*n|0\.(?:10?|15|22)\s*[uµμ])F?\b/i.test(p.value)
				)
		)
	);
}

const usbCPairs = {
	tx: [
		['A2', 'A3'],
		['B2', 'B3']
	],
	rx: [
		['B10', 'B11'],
		['A10', 'A11']
	]
};

export function isJack({ ref, libId }: Footprint) {
	if (/^J\d/.test(ref)) return true;
	const usb = libId.search(/USB/i);

	return usb >= 0 && /receptacle|type[-_ ]?[AC]/i.test(libId.slice(usb));
}

// Check the sockets independently of hub, USB 2 and mux recognition. Allow
// unfamiliar connector pinouts to fill a vacancy rather than proving a fault.
export function socketFaults(jacks: Footprint[]) {
	let usbC = 0;
	let usbA = 0;
	let unknown = 0;

	for (const jack of jacks) {
		const reversible = typeC(jack);
		const { tx, rx } = reversible ? usbCPairs : usbAPairs;
		const contacts = [...tx, ...rx].flat();

		if (!reversible && !contacts.every((n) => jack.pads.some((p) => p.number === n))) {
			if (jack.pads.length >= 9) unknown++;
			continue;
		}

		if (!distinct(pins(jack, contacts))) continue;

		if (reversible) usbC++;
		else usbA++;
	}

	const faults: string[] = [];

	if (usbC + unknown < 3) faults.push(`${usbC} of 3 SuperSpeed USB-C sockets`);

	if (usbA + unknown < 2) faults.push(`${usbA} of 2 SuperSpeed USB-A sockets`);

	if (!faults.length && usbC + usbA + unknown < 5) faults.push('fewer than 5 SuperSpeed sockets');

	return faults;
}

function muxRoute(parts: Footprint[], source: string[], mux: Footprint, integrated: boolean) {
	const common = integrated ? [6, 9] : [3, 7];
	const outputs = integrated ? [16, 20] : [14, 18];

	for (const [channel, pin] of common.entries()) {
		const trunk = link(parts, source, pair(mux, pin));

		if (trunk) return { trunk, branches: outputs.map((n) => n - 2 * channel) };
	}
}

export function lanes(parts: Footprint[], hub: Footprint, port: Port, jack: Footprint) {
	const [, txPin, rxPin, orientation] = port;
	const reversible = typeC(jack);
	const external = reversible && !orientation;

	const mux = external
		? parts.find(
				(p) =>
					part(p, /^HD3SS32(12|20)/i) &&
					[3, 6, 7, 9].some((n) => link(parts, pair(hub, rxPin), pair(p, n)))
			)
		: undefined;

	const integrated = mux && part(mux, /^HD3SS3220/i) ? mux : undefined;
	const results: Lane[] = [];

	const sockets = reversible ? usbCPairs : usbAPairs;

	for (const direction of ['tx', 'rx'] as const) {
		const tx = direction === 'tx';
		const start = tx ? txPin : rxPin;
		const route = mux ? muxRoute(parts, pair(hub, start), mux, Boolean(integrated)) : undefined;

		if (external && !route) continue;
		const branches = route?.branches ?? (orientation ? [start, start + 2] : [start]);
		const used = new Set<number>();

		for (const [face, socket] of sockets[direction].entries()) {
			const ends = pins(jack, socket);

			for (const [bank, branch] of branches.entries()) {
				if (used.has(bank)) continue;
				const paths = link(parts, ends, pair(mux ?? hub, branch));

				if (!paths) continue;
				used.add(bank);
				results.push({ tx, face, bank, pairs: route ? [paths, route.trunk] : [paths] });
				break;
			}
		}
	}

	const selector = mux ? net(mux, 9) : orientation ? net(hub, orientation) : '';

	return { results, selector, integrated, mux };
}
