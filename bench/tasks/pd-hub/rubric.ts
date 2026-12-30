import type { Board, Footprint } from '../../board.ts';
import { counted, yes } from '../../checks.ts';
import { segmentToPolygon, trackLength } from '../../geometry.ts';
import { isGround, isResistor, onNet } from '../../netlist.ts';
import type { Check } from '../../rubric.ts';
import type { Lane } from './ports.ts';
import { distinct, hubPins, lanes, net, part, pins, typeC, usb2, vbus } from './ports.ts';
import { ccController, currentSwitch, powerPath } from './power.ts';

function support(parts: Footprint[], hub: Footprint) {
	const { clock, reset, config } = hubPins(hub);
	const xi = net(hub, clock);
	const rst = net(hub, reset);
	const settings = pins(hub, config);

	return [
		hub.mpn || hub.value,
		xi && parts.some((p) => /^Y\d/.test(p.ref) && onNet(p, xi)) && 'clock',
		rst && parts.some((p) => isResistor(p) && onNet(p, rst)) && 'reset resistor',
		distinct(settings) &&
			(config.length === 3
				? settings.every((n) => parts.some((p) => isResistor(p) && onNet(p, n)))
				: parts.some((p) => part(p, /^W25/i) && settings.every((n) => onNet(p, n)))) &&
			'straps or flash'
	].filter(Boolean);
}

// A trace at each pad is stronger evidence than matching net names. It cannot
// establish continuity through the middle of a route; DRC checks that separately.
function layout(board: Board, pairs: Lane[]) {
	const tracks = Map.groupBy(board.copper.tracks, (t) => t.net);

	const pads = Map.groupBy(
		board.parts.flatMap((p) => p.pads),
		(p) => p.net
	);

	function covered(n: string) {
		const ends = pads.get(n) ?? [];
		const copper = tracks.get(n) ?? [];

		return (
			ends.length >= 2 &&
			ends.every((p) =>
				copper.some(
					(t) =>
						(p.layers.includes(t.layer) || p.layers.includes('*.Cu')) &&
						segmentToPolygon(t.start, t.end, p.outline) <= t.width / 2
				)
			)
		);
	}

	const length = (path: string[]) =>
		path.flatMap((n) => tracks.get(n) ?? []).reduce((sum, t) => sum + trackLength(t), 0);

	const routed = pairs.filter(({ paths }) => paths.flat().every(covered));

	const matched = routed.filter(({ paths }) =>
		paths.every((path, i) => i % 2 || Math.abs(length(path) - length(paths[i + 1]!)) <= 0.5)
	);

	return [
		{
			label: 'SuperSpeed tracks touch assigned pads',
			points: 5,
			...counted(routed.length, 16, 'connector pairs including hub-side nets')
		},
		{
			label: 'SuperSpeed P/N track length difference ≤ 0.5 mm',
			points: 3,
			...counted(matched.length, 16, 'pairs by planar length on each side of any mux')
		}
	];
}

export function taskChecks(board: Board): Check[] {
	const { parts } = board;
	const hub = parts.find((p) => part(p, /^(USB7206|VL822[- ]?Q[78])/i));
	const found = hub ? support(parts, hub) : [];
	const jacks = parts.filter((p) => /^J\d/.test(p.ref));
	const data: Footprint[] = [];
	const pairs: Lane[] = [];
	const reversible: string[] = [];
	let host: Footprint | undefined;

	if (hub) {
		for (const [index, port] of hubPins(hub).ports.entries()) {
			const d = port[0]!;
			const signals = pins(hub, [d, d + 1]);

			if (!distinct(signals)) continue;

			const jack = jacks.find(
				(p) => !data.includes(p) && usb2(p).every((n, i) => n === signals[i])
			);

			if (!jack || (!index && !typeC(jack))) continue;

			if (index && data.filter((p) => p !== host && typeC(p) === typeC(jack)).length >= 2) continue;

			if (!index) host = jack;

			data.push(jack);
			const { results, selector, integrated } = lanes(parts, hub, port, jack);
			pairs.push(...results);
			const cc = ccController(parts, jack);

			if (
				typeC(jack) &&
				results.length === 4 &&
				cc &&
				(cc === integrated || (selector && onNet(cc, selector)))
			)
				reversible.push(jack.ref);
		}
	}

	const charger = jacks.find(
		(p) => typeC(p) && !data.includes(p) && !usb2(p).some(Boolean) && vbus(p)
	);

	const pd = [charger, host].filter((p) => {
		const ic = p && ccController(parts, p);

		return ic && part(ic, /^(STM32G0B1|CYPD4236|TPS65987|TPS25751|HUSB238|CH224Q)/i);
	});

	const path = charger && host && powerPath(parts, vbus(charger), vbus(host));

	const protectedPorts = data.filter(
		(p) =>
			p !== host && currentSwitch(parts, p) && jacks.filter((j) => vbus(j) === vbus(p)).length === 1
	);

	const coupled = pairs.filter(
		({ tx, paths }) =>
			tx &&
			(paths.slice(0, 2).every((p) => p.length === 2) ||
				(paths.length === 4 && paths.slice(2).every((p) => p.length === 2)))
	);

	const arrays = parts.filter(
		(p) => part(p, /^(TPD[24]E|USBLC6|ESD)/i) && p.pads.some((pad) => isGround(pad.net))
	);

	const exposed = new Set(
		data.flatMap((p) =>
			pins(
				p,
				typeC(p)
					? ['A2', 'A3', 'B2', 'B3', 'A10', 'A11', 'B10', 'B11', 'A6', 'A7']
					: [2, 3, 5, 6, 8, 9]
			)
		)
	);

	const clamped = [...exposed].filter((n) => n && arrays.some((p) => onNet(p, n)));

	return [
		{
			label: 'Recognized Gen 2 hub and support circuits',
			points: 4,
			share: found.length / 4,
			detail: found.join(', ') || 'No known hub pinout'
		},
		{
			label: 'Distinct USB 2.0 hub ports',
			points: 5,
			...counted(data.length, 5, 'D+/D− pairs to upstream C, two downstream C and two A')
		},
		{
			label: 'SuperSpeed pairs to corresponding hub ports',
			points: 12,
			...counted(pairs.length, 16, 'TX/RX pairs by pad assignment, including both C orientations')
		},
		{
			label: 'Type-C CC and orientation control',
			points: 6,
			...counted(reversible.length, 3, 'data ports with four pairs and CC selection')
		},
		{
			label: 'PD controller CC connections',
			points: 4,
			...counted(pd.length, 2, 'charger and laptop CC pairs')
		},
		{
			label: 'Switched charger-to-laptop VBUS topology',
			points: 6,
			...yes(
				!!path,
				path
					? `${path.join(' → ')}; 100 W and reverse blocking unverified`
					: 'No known switched path between distinct rails'
			)
		},
		{
			label: 'Separate downstream current-limit outputs',
			points: 8,
			...counted(protectedPorts.length, 4, 'unique VBUS nets on known switch outputs')
		},
		{
			label: 'Series capacitors on TX pairs',
			points: 3,
			...counted(coupled.length, 8, 'connector TX pairs with both conductors coupled')
		},
		{
			label: 'Grounded ESD arrays on exposed data lines',
			points: 4,
			...counted(clamped.length, 42, 'connector data nets')
		},
		...layout(board, pairs)
	];
}
