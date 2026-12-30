import type { Board, Footprint } from '../../board.ts';
import { counted, falloff } from '../../checks.ts';
import { distance, round } from '../../geometry.ts';
import { isGround, isResistor, isTwoTerminal, onNet, otherNet, readOhms } from '../../netlist.ts';
import type { Check } from '../../rubric.ts';
import { routedParts } from './connectivity.ts';
import { pairChecks, retention, type Pair } from './layout.ts';

const identity = (part: Footprint) => `${part.mpn} ${part.value} ${part.libId}`;

const regulators = [
	{ model: /TPS62130/i, vin: 11, sw: 1, fb: 5, reference: 0.8, softStart: 9 },
	{ model: /TPS62A03/i, vin: 3, sw: 2, fb: 5, reference: 0.6 },
	{ model: /TPS62827/i, vin: 1, sw: 5, fb: 3, reference: 0.6 },
	{ model: /AP61302/i, vin: 3, sw: 4, fb: 1, reference: 0.6 }
];

function findRegulator(parts: Footprint[]) {
	for (const buck of parts) {
		const name = identity(buck);
		const supplyPins = regulators.find(({ model }) => model.test(name));

		if (supplyPins) return { buck, supplyPins };
	}
}

function nanofarads(cap: Footprint) {
	const [, whole, unit, fraction] = cap.value.match(/^([\d.]+)\s*([pnuµμ])(\d*)/i) ?? [];

	if (!unit) return NaN;

	return (
		Number(fraction ? `${whole}.${fraction}` : whole) *
		(/p/i.test(unit) ? 0.001 : /n/i.test(unit) ? 1 : 1000)
	);
}

function net(part: Footprint | undefined, number: string | number) {
	const name = part?.pads.find((pad) => pad.number === String(number))?.net ?? '';

	return /^unconnected-/i.test(name) ? '' : name;
}

const same = (a: string, b: string) => !!a && a === b && !isGround(a);

const between = (part: Footprint, a: string, b: string) =>
	!!a && !!b && a !== b && onNet(part, a) && onNet(part, b);

function check(label: string, points: number, items: boolean[], noun: string): Check {
	return { label, points, ...counted(items.filter(Boolean).length, items.length, noun) };
}

export function taskChecks(board: Board): Check[] {
	const parts = routedParts(board);
	const find = (pattern: RegExp) => parts.find((part) => pattern.test(identity(part)));
	const bridge = find(/\bJMS583\b/i);
	const socket = find(/2199230|MDT420M|MTSSD03|M\.?2[_ /-]*(?:socket[_ ]*)?(?:key[_ ]*)?M\b/i);

	const usb = parts.find(
		(part) => /USB[_ -]?C/i.test(identity(part)) && part.pads.some((pad) => pad.number === 'A4')
	);

	const chip = (pin: number) => net(bridge, pin);
	const port = (pin: string) => net(usb, pin);
	const drive = (pin: number) => net(socket, pin);
	const resistors = parts.filter(isResistor);
	const caps = parts.filter((part) => isTwoTerminal(part, 'C'));

	const shunt = (part: Footprint, signal: string) =>
		!!signal && onNet(part, signal) && isGround(otherNet(part, signal));

	const groundedCap = (signal: string) => caps.some((cap) => shunt(cap, signal));
	const rail = drive(2);
	const vbus = port('A4');
	const signal = (name: string) => !!name && !isGround(name) && name !== rail && name !== vbus;

	const flash = find(/\b(?:W25[QX]|GD25Q)/i);
	const clock = find(/25\s*MHz/i);
	const reset = chip(15);

	const support = check(
		'JMS583 support circuit',
		4,
		[
			!!bridge && isGround(chip(63)) && groundedCap(chip(2)),
			[
				[3, 2],
				[4, 6],
				[5, 5],
				[7, 1]
			].every(([a, b]) => same(chip(a!), net(flash, b!))),
			!!clock && signal(chip(50)) && onNet(clock, chip(50)),
			signal(reset) && (groundedCap(reset) || same(reset, net(find(/(?:STM|MAX)809/i), 2)))
		],
		'bridge supply, SPI flash wiring, clock input and reset checks. Firmware not verified.'
	);

	const cc = [port('A5'), port('B5')];

	const orientation = check(
		'USB-C orientation inputs and sink resistors',
		3,
		cc.flatMap((line, i) => {
			const independent = signal(line) && cc[0] !== cc[1];

			return [
				independent && same(line, chip(62 - i)),
				independent &&
					resistors.some((r) => shunt(r, line) && Math.abs((readOhms(r.value) ?? 0) - 5100) <= 510)
			];
		}),
		'independent CC connections and 5.1 kΩ pull-downs'
	);

	// JMS583 QFN64 pad map, P then N. Do not infer polarity or lane identity from net names.
	const pairs: Pair[] = [];
	const coupled: boolean[] = [];

	function pair(name: string, p: number, n: number, plus: string, minus: string, tx = false) {
		function leg(pin: number, end: string) {
			const start = chip(pin);
			const valid = signal(start) && signal(end) && plus !== minus && chip(p) !== chip(n);
			const cap = valid && tx && caps.find((c) => between(c, start, end));

			if (tx) {
				const nf = cap ? nanofarads(cap) : 0;
				coupled.push(nf >= 75 && nf <= 265);
			}

			if (cap) return [start, end];

			return valid && start === end ? [start] : [];
		}

		pairs.push({ name, p: leg(p, plus), n: leg(n, minus) });
	}

	pair('USB TX1', 21, 22, port('A2'), port('A3'), true);
	pair('USB RX1', 26, 27, port('B11'), port('B10'));
	pair('USB TX2', 24, 23, port('B2'), port('B3'), true);
	pair('USB RX2', 29, 28, port('A11'), port('A10'));
	pair('PCIe TX0', 45, 44, drive(49), drive(47), true);
	pair('PCIe RX0', 42, 41, drive(43), drive(41));
	pair('PCIe TX1', 38, 37, drive(37), drive(35), true);
	pair('PCIe RX1', 35, 34, drive(31), drive(29));
	pair('REFCLK', 48, 47, drive(55), drive(53));
	const legs = pairs.flatMap(({ p, n }) => [p.length > 0, n.length > 0]);

	const esd = parts.filter(
		(part) => /TPD4E|ESD|USBLC/i.test(identity(part)) && part.pads.some((pad) => isGround(pad.net))
	);

	const data = ['A2', 'A3', 'B2', 'B3', 'A10', 'A11', 'B10', 'B11', 'A6', 'A7', 'A5', 'B5'];

	const { buck, supplyPins } = findRegulator(parts) ?? {};
	const limiter = find(/TPS22975|TPS25200/i);

	const vin = supplyPins ? net(buck, supplyPins.vin) : '';
	const sw = supplyPins ? net(buck, supplyPins.sw) : '';

	const switched =
		!!limiter &&
		signal(vin) &&
		(/TPS22975/i.test(identity(limiter))
			? same(net(limiter, 1), vbus) && same(net(limiter, 7), vin)
			: same(net(limiter, 6), vbus) && same(net(limiter, 1), vin));

	const input = same(vin, vbus) || switched;

	const output =
		signal(sw) && parts.some((part) => /^L\d/.test(part.ref) && between(part, sw, rail));

	const power = check(
		'USB input and M.2 supply topology',
		4,
		[
			['A4', 'A9', 'B4', 'B9'].every((pad) => same(port(pad), vbus)) && isGround(port('A1')),
			input,
			output,
			!!rail && rail !== vbus && !isGround(rail) && groundedCap(rail),
			[4, 12, 14, 16, 18, 70, 72, 74].every((pin) => same(drive(pin), rail)),
			[3, 9, 15, 27, 33, 39, 45, 51, 57, 71, 73].every((pin) => isGround(drive(pin)))
		],
		'VBUS, buck, rail and return checks. Loaded voltage not measured.'
	);

	const fb = supplyPins ? net(buck, supplyPins.fb) : '';
	const upper = resistors.find((r) => between(r, fb, rail));
	const lower = resistors.find((r) => shunt(r, fb));

	const voltage =
		upper && lower && supplyPins && input && output && signal(fb)
			? supplyPins.reference * (1 + (readOhms(upper.value) ?? NaN) / (readOhms(lower.value) ?? NaN))
			: NaN;

	const feedback: Check = {
		label: 'M.2 regulator feedback',
		points: 3,
		share: Number(Math.abs(voltage - 3.3) <= 0.165),
		detail: Number.isFinite(voltage)
			? `Nominal ${round(voltage, 3)} V from the routed divider. Target 3.3 V ±5%, ignoring tolerance and load.`
			: 'No complete routed buck, inductor and feedback divider found.'
	};

	// Distances are pad to pad, including opposite-side bypass parts. No loop inductance model.
	function bypass(
		part: Footprint | undefined,
		pin: number,
		minNf: number,
		full: number,
		zero: number
	) {
		const pad = part?.pads.find((p) => p.number === String(pin));

		if (!pad?.net || isGround(pad.net)) return 0;
		const candidates = caps.filter((c) => shunt(c, pad.net) && nanofarads(c) >= minNf);

		return Math.max(
			0,
			...candidates.map((c) =>
				falloff(
					distance(
						pad,
						c.pads.find((p) => p.net === pad.net)!
					),
					full,
					zero
				)
			)
		);
	}

	const core = [2, 20, 25, 30, 31, 33, 36, 40, 43, 46, 49, 53];

	const decoupling =
		core.reduce(
			(sum, pin) => sum + (same(chip(pin), chip(2)) ? bypass(bridge, pin, 47, 2, 6) : 0),
			0
		) / core.length;

	const bulk =
		input && output && supplyPins
			? [
					bypass(buck, supplyPins.vin, 4700, 3, 8),
					bypass(socket, 2, 10000, 5, 12),
					bypass(socket, 74, 10000, 5, 12)
				]
			: [0, 0, 0];

	const local: Check = {
		label: 'Local supply bypass and bulk storage',
		points: 4,
		share: (decoupling + bulk.reduce((sum, v) => sum + v, 0) / 3) / 2,
		detail: `${round(100 * decoupling)}% core bypass (≥47 nF, 2–6 mm). Buck input ≥4.7 µF (3–8 mm), socket ends ≥10 µF (5–12 mm): ${bulk.map((v) => round(100 * v) + '%').join(', ')}. Nominal values and planar distances.`
	};

	const ramp = check(
		'Drive supply startup control',
		2,
		[
			input &&
				output &&
				!!supplyPins &&
				(!supplyPins.softStart || groundedCap(net(buck, supplyPins.softStart))),
			!!switched && output
		],
		'soft-start buck and upstream load switch checks. Inrush not measured.'
	);

	const activity = [chip(8), drive(10)].filter(signal);
	const leds = parts.filter((part) => /LED[_:]|LTST-/i.test(identity(part)));

	const indicator = leds.some((led) =>
		resistors.some((r) => {
			const ohms = readOhms(r.value) ?? 0;

			return (
				ohms >= 100 &&
				ohms <= 10000 &&
				activity.some(
					(sink) =>
						(same(net(led, 1), sink) && between(r, net(led, 2), rail)) ||
						(same(net(led, 2), rail) && between(r, net(led, 1), sink))
				)
			);
		})
	);

	return [
		support,
		orientation,
		check(
			'USB 2 fallback in both orientations',
			2,
			['A6', 'B6', 'A7', 'B7'].map(
				(pad, i) =>
					signal(port(pad)) && chip(17) !== chip(18) && same(port(pad), chip(i < 2 ? 18 : 17))
			),
			'D+/D− contacts routed to the bridge'
		),
		check(
			'SuperSpeed wiring in both orientations',
			5,
			legs.slice(0, 8),
			'TX/RX legs linked to matching bridge pads'
		),
		check('PCIe lanes to M-key socket', 5, legs.slice(8, 16), 'lane 0 and 1 TX/RX legs linked'),
		check(
			'PCIe clock and sidebands',
			3,
			[...legs.slice(16), same(chip(54), drive(50)), same(chip(55), drive(52))],
			'REFCLK legs, PERST# and CLKREQ# connections'
		),
		check(
			'TX coupling capacitors',
			2,
			coupled,
			'USB and PCIe TX legs with a 75–265 nF series capacitor'
		),
		check(
			'USB ESD coverage',
			2,
			data.map(port).map((line) => signal(line) && esd.some((part) => onNet(part, line))),
			'SuperSpeed, USB 2 and CC lines on grounded ESD parts'
		),
		power,
		feedback,
		local,
		ramp,
		{
			label: 'Activity LED and series resistor',
			points: 2,
			share: Number(indicator),
			detail: indicator
				? 'LED and resistor between drive rail and bridge or socket activity pad'
				: 'No matching activity path found'
		},
		...retention(board, socket),
		...pairChecks(board, pairs)
	];
}
