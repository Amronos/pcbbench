import type { Board, Footprint } from '../../board.ts';
import { counted } from '../../checks.ts';
import { isGround, isResistor, isTwoTerminal, onNet, otherNet, readOhms } from '../../netlist.ts';
import type { Check } from '../../rubric.ts';
import { pairChecks, retention, type Pair } from './layout.ts';

const identity = (part: Footprint) => `${part.mpn} ${part.value} ${part.libId}`;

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
	const { parts } = board;
	const find = (pattern: RegExp) => parts.find((part) => pattern.test(identity(part)));
	const bridge = find(/\bJMS583\b/i);
	const socket = find(/2199230|MDT420M|MTSSD03|M\.?2[_ /-]*(?:socket[_ ]*)?(?:key[_ ]*)?M\b/i);

	const usb = parts.find(
		(part) => /USB[_ -]?C/i.test(identity(part)) && net(part, 'A4') && net(part, 'B4')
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
		4,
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
			const cap = valid && tx && caps.some((c) => between(c, start, end));

			if (tx) coupled.push(cap);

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

	const buck = find(/TPS62130|TPS62A03|TPS62827|AP61302/i);
	const limiter = find(/TPS22975|TPS25200/i);

	const supplyPins = [
		{ model: /TPS62130/i, vin: 11, sw: 1 },
		{ model: /TPS62A03/i, vin: 3, sw: 2 },
		{ model: /TPS62827/i, vin: 1, sw: 5 },
		{ model: /AP61302/i, vin: 3, sw: 4 }
	].find(({ model }) => buck && model.test(identity(buck)));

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
		6,
		[
			['A4', 'A9', 'B4', 'B9'].every((pad) => same(port(pad), vbus)) && isGround(port('A1')),
			input,
			output,
			/3[.V]3/i.test(rail) && rail !== vbus && groundedCap(rail),
			[4, 12, 14, 16, 18, 70, 72, 74].every((pin) => same(drive(pin), rail)),
			[3, 9, 15, 27, 33, 39, 45, 51, 57, 71, 73].every((pin) => isGround(drive(pin)))
		],
		'VBUS, buck, rail and return checks. Loaded voltage not measured.'
	);

	const ramp = check(
		'Drive supply startup control',
		2,
		[
			input &&
				output &&
				!!buck &&
				(/TPS62130/i.test(identity(buck)) ? groundedCap(net(buck, 9)) : true),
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
			'SuperSpeed wiring in both orientations',
			8,
			legs.slice(0, 8),
			'TX/RX legs linked to matching bridge pads'
		),
		check('PCIe lanes to M-key socket', 7, legs.slice(8, 16), 'lane 0 and 1 TX/RX legs linked'),
		check(
			'PCIe clock and sidebands',
			4,
			[...legs.slice(16), same(chip(54), drive(50)), same(chip(55), drive(52))],
			'REFCLK legs, PERST# and CLKREQ# connections'
		),
		check('TX coupling capacitors', 4, coupled, 'USB and PCIe TX legs with a series capacitor'),
		check(
			'USB ESD coverage',
			4,
			data.map(port).map((line) => signal(line) && esd.some((part) => onNet(part, line))),
			'SuperSpeed, USB 2 and CC lines on grounded ESD parts'
		),
		power,
		ramp,
		{
			label: 'Activity LED and series resistor',
			points: 4,
			share: Number(indicator),
			detail: indicator
				? 'LED and resistor between drive rail and bridge or socket activity pad'
				: 'No matching activity path found'
		},
		retention(board, socket),
		...pairChecks(board, pairs)
	];
}
