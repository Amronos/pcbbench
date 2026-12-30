import type { Footprint } from '../../board.ts';
import { isResistor, onNet } from '../../netlist.ts';
import { distinct, net, part, pins, vbus } from './ports.ts';

const ccPins: [RegExp, number[]][] = [
	[/^CYPD4236/i, [9, 7]],
	[/^CYPD4236/i, [22, 24]],
	[/^TPS65987/i, [24, 26]],
	[/^TPS25751/i, [28, 29]],
	[/^CH224Q/i, [7, 6]],
	[/^HUSB238/i, [3, 4]],
	[/^TPS25810/i, [11, 13]],
	[/^HD3SS3220/i, [2, 1]],
	[/^TUSB321/i, [1, 2]]
];

function matches(fp: Footprint, numbers: number[], lines: string[]) {
	return pins(fp, numbers).every((n, i) => n === lines[i]);
}

export function ccController(parts: Footprint[], jack: Footprint) {
	const cc = pins(jack, ['A5', 'B5']);

	if (!distinct(cc)) return;

	for (const p of parts) {
		if (part(p, /^TCPP0[13]/i)) {
			const sink = part(p, /^TCPP01/i);

			if (!matches(p, sink ? [7, 9] : [15, 13], cc)) continue;
			const lines = pins(p, sink ? [3, 1] : [1, 3]);

			if (!distinct(lines)) return;

			return parts.find(
				(m) =>
					part(m, /^STM32G0B1/i) && (matches(m, [28, 27], lines) || matches(m, [38, 40], lines))
			);
		}

		if (ccPins.some(([model, pair]) => part(p, model) && matches(p, pair, cc))) return p;
	}
}

export function currentSwitch(parts: Footprint[], jack: Footprint) {
	const bus = vbus(jack);

	return parts.find((p) => {
		const connects = (input: number, output: number) =>
			net(p, output) === bus && distinct([bus, net(p, input)]);

		if (part(p, /^TPS25810/i)) return connects(2, 14);

		if (part(p, /^TPS2065/i)) return connects(5, 1);

		return part(p, /^TPS(255[23]|25221)/i) && connects(1, 6);
	});
}

// Only follow known power terminals, not sense, control or bias pins. The
// graph describes possible conduction, not firmware policy or reverse blocking.
export function powerPath(parts: Footprint[], input: string, host: string) {
	if (!distinct([input, host])) return;
	const edges = new Map<string, { to: string; ref: string; switched: boolean }[]>();

	function add(p: Footprint, a: number, b: number, switched: boolean, reverse = false) {
		const from = net(p, a);
		const to = net(p, b);

		if (!distinct([from, to])) return;
		edges.set(from, [...(edges.get(from) ?? []), { to, ref: p.ref, switched }]);

		if (reverse) add(p, b, a, switched);
	}

	for (const p of parts) {
		if (part(p, /^(CSD1757[78]|AON7544)/i)) {
			const gate = net(p, 4);

			if (gate && parts.some((ic) => part(ic, /^TCPP/i) && onNet(ic, gate)))
				add(p, 1, 5, true, true);
		}

		if (part(p, /^TPS25947/i) && net(p, 1)) add(p, 5, 6, true);

		if (part(p, /^TPS65987/i)) add(p, 11, 13, true);

		if (part(p, /^TPS25751/i)) add(p, 20, 32, true);

		if (part(p, /^LM61460/i)) add(p, 8, 10, false);

		if (/^L\d/.test(p.ref) || (isResistor(p) && /^\d+(\.\d+)?\s*m[ΩR]/.test(p.value)))
			add(p, 1, 2, false, true);
	}

	const reached = new Map<string, { path: string[]; switched: boolean }>([
		[input, { path: [], switched: false }]
	]);

	for (const [from, state] of reached) {
		for (const edge of edges.get(from) ?? []) {
			if (reached.has(edge.to)) continue;
			reached.set(edge.to, {
				path: [...state.path, edge.ref],
				switched: state.switched || edge.switched
			});
		}
	}

	const result = reached.get(host);

	return result?.switched ? result.path : undefined;
}
