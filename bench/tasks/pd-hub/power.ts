import type { Footprint } from '../../board.ts';
import { isGround, isResistor, onNet, otherNet, readOhms } from '../../netlist.ts';
import type { Routes } from './copper.ts';
import { distinct, net, part, pins, typeC, vbus } from './ports.ts';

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

export function ccController(parts: Footprint[], jack: Footprint, { connected }: Routes) {
	const cc = pins(jack, ['A5', 'B5']);

	if (!distinct(cc) || !cc.every(connected)) return;

	for (const p of parts) {
		if (part(p, /^TCPP0[13]/i)) {
			const sink = part(p, /^TCPP01/i);

			if (!matches(p, sink ? [7, 9] : [15, 13], cc)) continue;
			const lines = pins(p, sink ? [3, 1] : [1, 3]);

			if (!distinct(lines) || !lines.every(connected)) return;

			return parts.find(
				(m) =>
					part(m, /^STM32G0B1/i) && (matches(m, [28, 27], lines) || matches(m, [38, 40], lines))
			);
		}

		if (ccPins.some(([model, pair]) => part(p, model) && matches(p, pair, cc))) return p;
	}
}

function busContacts(jack: Footprint) {
	const bus = vbus(jack);

	return (
		!typeC(jack) ||
		['A4', 'A9', 'B4', 'B9'].every(
			(pin) => !jack.pads.some((p) => p.number === pin) || net(jack, pin) === bus
		)
	);
}

const shunt = (p: Footprint) => isResistor(p) && /^\d+(\.\d+)?\s*m[ΩR]/.test(p.value);

export function busFault(parts: Footprint[], jack: Footprint, routes: Routes) {
	const bus = vbus(jack);

	if (!bus || !busContacts(jack)) return `${jack.ref} lacks a common VBUS connection`;

	if (!routes.connected(bus)) return `${jack.ref} has an open VBUS route on ${bus}`;

	const source = parts.some(
		(p) =>
			p !== jack &&
			onNet(p, bus) &&
			!/^(C|TP)\d/.test(p.ref) &&
			(!isResistor(p) || shunt(p) || (readOhms(p.value) ?? 0) < 1)
	);

	if (!source) return `${jack.ref} has no power path beyond passives or test points`;
}

function switchPins(ic: Footprint) {
	if (part(ic, /^TPS25810/i)) return { input: 2, output: 14, enable: 6, ground: 12 };

	if (part(ic, /^TPS2065/i)) return { input: 5, output: 1, enable: 4, ground: 2 };

	if (part(ic, /^TPS(255[23]|25221)/i)) return { input: 1, output: 6, enable: 3, ground: 2 };
}

function grounded(ic: Footprint, pin: number) {
	return ic.pads.some((pad) => pad.number === String(pin) && isGround(pad.net));
}

export function currentSwitch(parts: Footprint[], jack: Footprint, routes: Routes) {
	const bus = vbus(jack);
	const fault = busFault(parts, jack, routes);

	if (fault) return { fault };

	for (const ic of parts) {
		const pin = switchPins(ic);

		if (!pin || net(ic, pin.output) !== bus) continue;
		const input = net(ic, pin.input);

		if (input === bus) return { fault: `${ic.ref} shorts its input to its output` };

		if (part(ic, /^TPS25810/i) && (net(ic, 3) !== input || net(ic, 15) !== bus))
			return { fault: `${ic.ref} needs both IN1 and both OUT pads connected` };

		if (!routes.connected(input)) return { fault: `${ic.ref} has no routed input` };

		if (!grounded(ic, pin.ground)) return { fault: `${ic.ref} lacks ground` };

		if (
			!routes.connected(net(ic, pin.enable)) &&
			!(part(ic, /^TPS2552/i) && grounded(ic, pin.enable))
		)
			return { fault: `${ic.ref} has no active enable connection` };
		const jumper = bypassed(parts, ic);

		if (jumper) return { fault: `${jumper.ref} bypasses ${ic.ref}` };

		if (!limitSet(parts, ic, routes)) return { fault: `${ic.ref} lacks a valid limit network` };

		return { ic, input };
	}

	return { unknown: `Could not identify a switch for ${jack.ref} on ${bus}` };
}

function bypassed(parts: Footprint[], ic: Footprint) {
	const pin = switchPins(ic);

	if (!pin) return;
	const input = net(ic, pin.input);
	const output = net(ic, pin.output);

	return parts.find(
		(p) => isResistor(p) && readOhms(p.value) === 0 && onNet(p, input) && onNet(p, output)
	);
}

function settingResistor(parts: Footprint[], setting: string, { connected }: Routes) {
	if (!connected(setting)) return;
	const [resistor, extra] = parts.filter((p) => isResistor(p) && onNet(p, setting));

	if (!resistor || extra) return;

	return { ohms: readOhms(resistor.value) ?? 0, other: otherNet(resistor, setting) };
}

export function limitSet(parts: Footprint[], ic: Footprint, routes: Routes) {
	if (part(ic, /^TPS2065/i)) return true; // fixed limit
	const usesReference = part(ic, /^TPS25810/i);
	const setting = settingResistor(parts, net(ic, usesReference ? 10 : 5), routes);

	if (!setting) return false;
	const { other, ohms } = setting;

	if (usesReference)
		return other === net(ic, 9) && routes.connected(other) && Math.abs(ohms - 100_000) <= 1_000;

	if (!isGround(other)) return false;

	return part(ic, /^TPS25221/i)
		? ohms >= 20_000 && ohms <= 210_000
		: ohms >= 15_000 && ohms <= 232_000;
}

function fuseConnected(parts: Footprint[], ic: Footprint, routes: Routes) {
	const enable = net(ic, 1);

	if (!grounded(ic, 8) || !routes.connected(enable)) return false;

	const drive = parts.some(
		(p) =>
			p !== ic &&
			onNet(p, enable) &&
			(/^U\d/.test(p.ref) || (isResistor(p) && !isGround(otherNet(p, enable))))
	);

	const limit = settingResistor(parts, net(ic, 9), routes);

	return drive && limit && isGround(limit.other) && limit.ohms >= 549 && limit.ohms <= 6650;
}

// Only follow known power terminals, not sense, control or bias pins. The
// graph describes possible conduction, not firmware policy or reverse blocking.
export function powerPath(
	parts: Footprint[],
	charger: Footprint,
	laptop: Footprint,
	routes: Routes,
	traceNetlist = false
) {
	const input = vbus(charger);
	const host = vbus(laptop);

	if (!busContacts(charger) || !busContacts(laptop)) return;

	if (!distinct([input, host])) return;
	const edges = new Map<string, { to: string; device: Footprint; switched: boolean }[]>();

	function add(p: Footprint, a: number, b: number, switched: boolean, reverse = false) {
		const from = net(p, a);
		const to = net(p, b);

		if (!distinct([from, to])) return;

		if (!traceNetlist && (!routes.connected(from) || !routes.connected(to))) return;
		edges.set(from, [...(edges.get(from) ?? []), { to, device: p, switched }]);

		if (reverse) add(p, b, a, switched);
	}

	for (const p of parts) {
		if (part(p, /^(CSD1757[78]|AON7544)/i)) {
			const gate = net(p, 4);
			const source = net(p, 1);

			const driven =
				routes.connected(gate) &&
				parts.some(
					(ic) =>
						(part(ic, /^TCPP01/i) && matches(ic, [5, 4, 8], [gate, source, net(p, 5)])) ||
						(part(ic, /^TCPP03/i) &&
							(matches(ic, [5, 6], [gate, source]) || matches(ic, [7, 8], [gate, source])))
				);

			if (traceNetlist || driven) add(p, 1, 5, true, true);
		}

		if (part(p, /^TPS25947/i) && (traceNetlist || fuseConnected(parts, p, routes)))
			add(p, 5, 6, true);

		if (
			part(p, /^TPS65987/i) &&
			(traceNetlist || (net(p, 11) === net(p, 12) && net(p, 13) === net(p, 14)))
		)
			add(p, 11, 13, true);

		if (part(p, /^TPS25751/i)) add(p, 20, 32, true);

		if (
			part(p, /^LM61460/i) &&
			(traceNetlist ||
				(net(p, 8) === net(p, 12) && routes.connected(net(p, 7)) && routes.connected(net(p, 4))))
		)
			add(p, 8, 10, false);

		if (/^L\d/.test(p.ref) || shunt(p)) add(p, 1, 2, false, true);
	}

	const reached = new Map<
		string,
		{ path: { from: string; device: Footprint }[]; switched: boolean }
	>([[input, { path: [], switched: false }]]);

	for (const [from, state] of reached) {
		for (const edge of edges.get(from) ?? []) {
			if (reached.has(edge.to)) continue;
			reached.set(edge.to, {
				path: [...state.path, { from, device: edge.device }],
				switched: state.switched || edge.switched
			});
		}
	}

	const result = reached.get(host);

	if (!result?.switched) return;
	const legs = [...result.path, { from: host, device: laptop }];

	const trunk = (minimum: number, redundant: boolean) =>
		legs.every(({ from, device }, i) =>
			routes.route(from).trunk(legs[i - 1]?.device ?? charger, device, minimum, redundant)
		);

	return {
		legs: legs.map(({ from, device }, i) => ({
			rail: from,
			start: legs[i - 1]?.device ?? charger,
			end: device
		})),
		refs: result.path.map(({ device }) => device.ref),
		// Screening thresholds, not ampacity: ignore pours' internal necks and
		// treat parallel vias as redundant, without assuming drill or plating.
		wide: trunk(0.6, false),
		redundant: trunk(0, true)
	};
}
