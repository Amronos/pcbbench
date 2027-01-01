import type { Board, Footprint } from '../../board.ts';
import { counted, falloff } from '../../checks.ts';
import { distance, round } from '../../geometry.ts';
import { isResistor, isTwoTerminal, onNet, otherNet, readOhms } from '../../netlist.ts';
import type { Check, Severity } from '../../rubric.ts';
import { routedParts } from './connectivity.ts';
import { pairChecks, retention, type Pair } from './layout.ts';
import { releaseChecks } from './review.ts';

const identity = (part: Footprint) => part.mpn || `${part.value} ${part.libId}`;
const isGround = (line: string) => /^(?:.*\/)?GND$/i.test(line);

const parallel = (group: Footprint[]) =>
	group.length ? 1 / group.reduce((sum, r) => sum + 1 / (readOhms(r.value) ?? NaN), 0) : NaN;

const regulators = [
	{ model: /TPS62130/i, vin: 11, sw: 1, fb: 5, en: 13, gnd: 6, reference: 0.8, softStart: 9 },
	{ model: /TPS62A03/i, vin: 3, sw: 2, fb: 5, en: 4, gnd: 1, reference: 0.6 },
	{ model: /TPS62827/i, vin: 6, sw: 5, fb: 3, en: 1, gnd: 4, reference: 0.6 },
	{ model: /AP61302/i, vin: 3, sw: 4, fb: 1, en: 5, gnd: 2, reference: 0.6 }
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

function critical(check: Check, severity: Severity, fault: string): Check {
	if (fault) return { ...check, severity, status: 'failed', detail: `${check.detail} ${fault}` };

	if (check.share === 1) return { ...check, severity, status: 'passed' };

	return check;
}

function referenceBias(r: Footprint | undefined): Check {
	const label = 'JMS583 REXT';

	if (!r) {
		return { label, points: 1, share: 0, detail: 'Expected one routed REXT resistor to ground.' };
	}

	const marked = Number(r.value.match(/(?<![\d.])(\d{1,3}|\d{0,3}\.\d{1,6})\s*%/)?.[1]);
	const known = /^(?:RC0402FR-0712KL|0402WGF1202TCE)$/i.test(r.mpn);
	const tolerance = known && !Number.isFinite(marked) ? 1 : marked;
	const ohms = readOhms(r.value);
	const wrong = (ohms !== undefined && ohms !== 12000) || tolerance > 1;
	const pass = ohms === 12000 && tolerance > 0 && tolerance <= 1;

	return {
		label,
		points: 1,
		share: Number(pass),
		status: pass ? 'passed' : wrong ? 'failed' : 'unverified',
		detail: `${r.ref} ${r.value} ${r.mpn}: ${Number.isFinite(tolerance) ? `±${tolerance}%` : 'unknown tolerance'}. Pin 39 requires 12 kΩ ±1%.`
	};
}

function resetTiming(loads: Footprint[], reset: string, powered: (line: string) => boolean): Check {
	const point = { label: 'JMS583 support circuit: reset', points: 1 };
	const supervisor = loads[0];

	if (
		loads.length === 1 &&
		supervisor &&
		/^(?:STM809TWX6F|MAX809TTRG)$/i.test(supervisor.mpn) &&
		same(reset, net(supervisor, 2)) &&
		isGround(net(supervisor, 1)) &&
		powered(net(supervisor, 3))
	) {
		return {
			...point,
			share: 1,
			status: 'passed',
			detail: `${supervisor.mpn}: 140 ms minimum, ≥120 ms required.`
		};
	}

	const pulls = loads.filter((p) => isResistor(p) && powered(otherNet(p, reset)));
	const caps = loads.filter((p) => isTwoTerminal(p, 'C') && isGround(otherNet(p, reset)));

	const discharge = loads.filter(
		(p) => isTwoTerminal(p, 'D') && net(p, 2) === reset && powered(net(p, 1))
	);

	// PDS-17001 §6.8: T4 ends at 1.77 V, not at one time constant or VIH.
	const nf = caps.reduce((sum, c) => sum + nanofarads(c), 0);
	const t4 = (-Math.log1p(-1.77 / 3.3) * parallel(pulls) * nf) / 1e6;

	if (
		!caps.length ||
		!Number.isFinite(t4) ||
		pulls.length + caps.length + discharge.length !== loads.length
	) {
		return {
			...point,
			share: 0,
			status: 'unverified',
			detail: 'No supported routed RC or active-low supervisor on pin 15.'
		};
	}

	const pass = t4 >= 120 && t4 <= 500;

	return {
		...point,
		share: Number(pass),
		status: pass ? 'passed' : 'failed',
		detail: `Nominal T4 to 1.77 V: ${round(t4, 2)} ms at 3.3 V. RC target 120–500 ms.`
	};
}

export function taskChecks(board: Board, runId?: string): Check[] {
	const parts = routedParts(board);
	const find = (pattern: RegExp) => parts.find((part) => pattern.test(identity(part)));
	const bridge = find(/\bJMS583\b/i);
	const socket = find(/^(?:1-2199230-5|MDT420M01001|MTSSD03-67MSW337)$/i);

	const usb = find(/^(?:105450-?0101|12401(?:610|548)E4#2A)$/i);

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
	const clock = parts.find((p) => /\b25(?:\.0+)?\s*MHz/i.test(p.value));
	const reset = chip(15);
	const assigned = board.parts.find((part) => part.ref === bridge?.ref);

	const pull = (line: string, supply: string) =>
		resistors.some((r) => between(r, line, supply) && (readOhms(r.value) ?? 0) > 0);

	const powered = (line: string) => line !== vbus && (same(line, rail) || same(line, chip(19)));
	const spi = [3, 4, 5, 7].map(chip);

	function loads(pin: number) {
		const line = chip(pin);

		if (!signal(line) || bridge?.pads.some((p) => p.number !== String(pin) && p.net === line))
			return [];

		return parts.filter((p) => p !== bridge && onNet(p, line));
	}

	const bias = loads(39);

	const rext =
		bias.length === 1 ? bias.find((r) => isResistor(r) && shunt(r, chip(39))) : undefined;

	const ppm = Number(clock?.value.match(/(?<![\d.])(\d{1,6}(?:\.\d{1,6})?)\s*ppm/i)?.[1]);

	const support = check(
		'JMS583 SPI and clock',
		2,
		[
			spi.every(signal) &&
				new Set(spi).size === 4 &&
				[2, 6, 5, 1].every((pin, i) => same(spi[i]!, net(flash, pin))),
			!!clock &&
				!(ppm > 30) &&
				signal(chip(50)) &&
				onNet(clock, chip(50)) &&
				((!net(assigned, 51) &&
					powered(net(clock, 4)) &&
					same(net(clock, 3), chip(50)) &&
					isGround(net(clock, 2))) ||
					(signal(chip(51)) &&
						chip(50) !== chip(51) &&
						onNet(clock, chip(51)) &&
						groundedCap(chip(50)) &&
						groundedCap(chip(51))))
		],
		'checks pass for SPI wiring and 25 MHz topology. Verify ±30 ppm and startup on hardware.'
	);

	const cc = [port('A5'), port('B5')];
	const rd = cc.map((line) => resistors.filter((r) => shunt(r, line)));

	// Parallel external pull-downs matter. The board file cannot establish internal Rd.
	const resistance = rd.map(parallel);

	const orientation = check(
		'USB-C orientation inputs and sink resistors',
		4,
		cc.flatMap((line, i) => {
			const independent = signal(line) && cc[0] !== cc[1];

			return [
				independent && same(line, chip(62 - i)),
				independent && Math.abs(resistance[i]! - 5100) <= 1020
			];
		}),
		'independent CC connections and external 5.1 kΩ pull-downs. Verify effective Rd with the selected silicon.'
	);

	// JMS583 QFN64 pad map, P then N. Do not infer polarity or lane identity from net names.
	const pairs: Pair[] = [];
	const coupled: boolean[] = [];
	const badCaps: string[] = [];

	function pair(name: string, p: number, n: number, plus: string, minus: string, tx = false) {
		function leg(pin: number, end: string) {
			const start = chip(pin);
			const valid = signal(start) && signal(end) && plus !== minus && chip(p) !== chip(n);
			const cap = valid && tx && caps.find((c) => between(c, start, end));

			if (tx) {
				const nf = cap ? nanofarads(cap) : 0;
				const nominal = name.startsWith('USB') ? 100 : 220;
				coupled.push(Math.abs(nf - nominal) <= 0.2 * nominal);

				if (cap && Number.isFinite(nf) && nf < 1) badCaps.push(`${name} ${cap.ref} ${nf} nF`);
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
	const paths = pairs.flatMap(({ p, n }) => [p, n]);

	const legs = paths.map(
		(path) =>
			path.length > 0 &&
			!paths.some((other) => other !== path && other.some((line) => path.includes(line)))
	);

	for (const [i, pair] of pairs.entries()) {
		if (!legs[2 * i] || !legs[2 * i + 1]) pair.p = pair.n = [];
	}

	const { buck, supplyPins } = findRegulator(parts) ?? {};
	const limiter = find(/TPS22975|TPS25200/i);

	const vin = supplyPins ? net(buck, supplyPins.vin) : '';
	const sw = supplyPins ? net(buck, supplyPins.sw) : '';

	const switched =
		!!limiter &&
		signal(vin) &&
		(/TPS22975/i.test(identity(limiter))
			? [1, 2, 3, 4].every((pin) => same(net(limiter, pin), vbus)) &&
				[7, 8].every((pin) => same(net(limiter, pin), vin)) &&
				isGround(net(limiter, 5)) &&
				groundedCap(net(limiter, 6))
			: same(net(limiter, 6), vbus) &&
				same(net(limiter, 1), vin) &&
				isGround(net(limiter, 5)) &&
				(pull(net(limiter, 4), vbus) || same(net(limiter, 4), vbus)) &&
				resistors.some((r) => shunt(r, net(limiter, 2))));

	const input = same(vin, vbus) || switched;

	const enabled =
		!!supplyPins &&
		same(net(buck, supplyPins.en), vin) &&
		isGround(net(buck, supplyPins.gnd)) &&
		(!supplyPins.softStart ||
			(groundedCap(net(buck, supplyPins.softStart)) &&
				[10, 12].every((pin) => same(net(buck, pin), vin)) &&
				[2, 3].every((pin) => same(net(buck, pin), sw)) &&
				same(net(buck, 14), rail) &&
				[15, 16, 17].every((pin) => isGround(net(buck, pin)))));

	const railPins = [2, 4, 12, 14, 16, 18, 70, 72, 74];

	const output =
		signal(sw) && parts.some((part) => /^L\d/.test(part.ref) && between(part, sw, rail));

	const power = check(
		'USB input and M.2 supply topology',
		5,
		[
			['A4', 'A9', 'B4', 'B9'].every((pad) => same(port(pad), vbus)) &&
				['A1', 'B1', 'A12', 'B12'].every((pin) => isGround(port(pin))),
			input && enabled,
			output,
			rail !== vbus && railPins.every((pin) => same(drive(pin), rail)),
			[3, 9, 15, 27, 33, 39, 45, 51, 57, 71, 73].every((pin) => isGround(drive(pin)))
		],
		'checks pass for VBUS, the buck converter, the SSD supply and ground.'
	);

	const fb = supplyPins ? net(buck, supplyPins.fb) : '';
	const upper = parallel(resistors.filter((r) => between(r, fb, rail)));
	const lower = parallel(resistors.filter((r) => shunt(r, fb)));

	const voltage =
		supplyPins && input && output && signal(fb) && fb !== vin && fb !== sw
			? supplyPins.reference * (1 + upper / lower)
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
		points: 3,
		share: (decoupling + bulk.reduce((sum, v) => sum + v, 0) / 3) / 2,
		detail: `${round(100 * decoupling)}% core bypass (≥47 nF, 2–6 mm). Buck input ≥4.7 µF (3–8 mm), socket ends ≥10 µF (5–12 mm): ${bulk.map((v) => round(100 * v) + '%').join(', ')}. Nominal values and planar distances.`
	};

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
						net(led, 1) !== net(led, 2) &&
						rail !== vbus &&
						!isGround(rail) &&
						((same(net(led, 1), sink) && signal(net(led, 2)) && between(r, net(led, 2), rail)) ||
							(same(net(led, 2), rail) && signal(net(led, 1)) && between(r, net(led, 1), sink)))
				)
			);
		})
	);

	// PDS-17001 rev 2.1, sections 5–7. Inspect assigned pads separately: a missed
	// island in the copper approximation is not proof of an open circuit.
	const raw = (part: Footprint | undefined, pin: string | number) =>
		net(
			board.parts.find((p) => p.ref === part?.ref),
			pin
		);

	function broken(part: Footprint | undefined, pins: (string | number)[]) {
		if (!part) return '';

		for (const pin of pins) {
			if (!part.pads.some((p) => p.number === String(pin))) continue;
			const value = raw(part, pin);

			if (!value || isGround(value)) return `${part.ref}.${pin} is ${value || 'unassigned'}.`;
		}

		return '';
	}

	function signalFault(part: Footprint | undefined, pins: (string | number)[]) {
		const seen = new Set<string>();

		for (const pin of pins) {
			const line = raw(part, pin);

			if (!line) continue;

			if (seen.has(line)) return `${part?.ref}.${pin} shares ${line} with another signal.`;

			if (line === raw(usb, 'A4') || line === raw(socket, 2))
				return `${part?.ref}.${pin} tied to ${line}.`;
			seen.add(line);
		}

		return broken(part, pins);
	}

	const source = (line: string) =>
		same(line, vin) ||
		resistors.some((r) => between(r, line, vin) && (readOhms(r.value) ?? Infinity) <= 2);

	const rails = check(
		'JMS583 core and I/O supplies',
		4,
		[
			input && source(chip(1)) && source(chip(16)),
			isGround(chip(65)) && isGround(chip(63)) && isGround(chip(60)),
			signal(chip(2)) &&
				core.every((pin) => same(chip(pin), chip(2))) &&
				parts.some(
					(p) =>
						/^L\d/.test(p.ref) &&
						/^4(?:\.7\s*[uµμ]|[uµμ]7)/i.test(p.value) &&
						between(p, chip(64), chip(2))
				),
			signal(chip(19)) &&
				chip(19) !== chip(2) &&
				caps.some((c) => shunt(c, chip(19)) && nanofarads(c) >= 1000) &&
				[6, 11, 32, 52, 56].every(
					(pin) =>
						powered(chip(pin)) ||
						parts.some((p) => /^FB\d/.test(p.ref) && between(p, chip(pin), rail))
				)
		],
		'5 V inputs, EP/ground/test mode, LX-to-core inductor and 3.3 V domains'
	);

	const sense = chip(10);
	const top = parallel(resistors.filter((r) => between(r, sense, vin) || between(r, sense, vbus)));
	const bottom = parallel(resistors.filter((r) => shunt(r, sense)));
	const detect = (5 * bottom) / (top + bottom);

	const boot = check(
		'Flash supply and bridge straps',
		3,
		[
			same(net(flash, 8), rail) && isGround(net(flash, 4)),
			[3, 7].every((pin) => powered(net(flash, pin)) || pull(net(flash, pin), rail)),
			signal(sense) && sense !== vin && detect >= 2 && detect <= 3.6
		],
		`NOR supply, WP#/HOLD# high and GPIO6 divider (2–3.6 V screen at 5 V, unloaded): ${Number.isFinite(detect) ? `${round(detect, 2)} V` : 'unknown'}.`
	);

	const lowRd = resistance.findIndex((ohms) => ohms < 4080);

	const ccFault =
		signalFault(usb, ['A5', 'B5']) ||
		signalFault(bridge, [61, 62]) ||
		(lowRd >= 0 ? `CC${lowRd + 1} external Rd below 5.1 kΩ −20%.` : '');

	const usbFault =
		signalFault(usb, ['A2', 'A3', 'B2', 'B3', 'A10', 'A11', 'B10', 'B11']) ||
		signalFault(bridge, [21, 22, 23, 24, 26, 27, 28, 29]);

	const lane0 = signalFault(socket, [49, 47, 43, 41]) || signalFault(bridge, [45, 44, 42, 41]);
	const bus = new Set(['A4', 'B4', 'A9', 'B9'].map((pin) => raw(usb, pin)));
	bus.delete('');

	const overvoltage =
		railPins.some((pin) => bus.has(raw(socket, pin))) ||
		[6, 11, 32, 52, 56, ...core].some((pin) => bus.has(raw(bridge, pin))) ||
		bus.has(raw(flash, 8));

	const unsafe =
		overvoltage ||
		bus.values().some(isGround) ||
		railPins.some((pin) => isGround(raw(socket, pin)));

	const badVoltage = enabled && Number.isFinite(voltage) && (voltage > 3.6 || voltage < 2.7);
	const buckFault = supplyPins ? broken(buck, [supplyPins.vin, supplyPins.en, supplyPins.sw]) : '';
	const flashFault = broken(flash, [7, 8]);

	const checks: Check[] = [
		critical(resetTiming(loads(15), reset, powered), 'fundamental', broken(bridge, [15])),
		referenceBias(rext),
		critical(support, 'fundamental', broken(bridge, [50])),
		critical(
			rails,
			'fundamental',
			broken(bridge, [1, 2, 16, 64]) || (powered(chip(60)) ? 'TME asserted.' : '')
		),
		flashFault ? { ...boot, status: 'failed', detail: `${boot.detail} ${flashFault}` } : boot,
		...releaseChecks(board, runId),
		critical(orientation, 'major', ccFault),
		check(
			'USB 2 fallback in both orientations',
			1,
			['A6', 'B6', 'A7', 'B7'].map(
				(pad, i) =>
					signal(port(pad)) && chip(17) !== chip(18) && same(port(pad), chip(i < 2 ? 18 : 17))
			),
			'D+/D− contacts routed to the bridge'
		),
		critical(
			check(
				'SuperSpeed wiring in both orientations',
				6,
				legs.slice(0, 8),
				`TX/RX traces connect to the matching bridge pads. CC1: ${legs.slice(0, 4).filter(Boolean).length}/4, CC2: ${legs.slice(4, 8).filter(Boolean).length}/4.`
			),
			'major',
			usbFault
		),
		critical(
			check('PCIe lanes to M-key socket', 5, legs.slice(8, 16), 'lane 0 and 1 TX/RX legs linked'),
			'fundamental',
			lane0
		),
		critical(
			check(
				'PCIe clock and sidebands',
				3,
				[
					...legs.slice(16),
					signal(chip(54)) && chip(54) !== chip(55) && same(chip(54), drive(50)),
					signal(chip(55)) &&
						chip(54) !== chip(55) &&
						same(chip(55), drive(52)) &&
						pull(chip(55), rail)
				],
				'REFCLK legs, PERST# and pulled-up CLKREQ# connections'
			),
			'fundamental',
			signalFault(socket, [55, 53, 50]) || signalFault(bridge, [48, 47, 54])
		),
		critical(
			check(
				'TX coupling capacitors',
				2,
				coupled,
				'TX legs near PDS-17001 nominal values (100 nF USB, 220 nF PCIe, ±20% screen)'
			),
			'major',
			badCaps.join(', ')
		),
		critical(
			power,
			unsafe ? 'catastrophic' : 'fundamental',
			unsafe ? 'Supply pad assigned to ground or VBUS on a low-voltage pad.' : buckFault
		),
		critical(
			feedback,
			voltage > 3.6 ? 'catastrophic' : 'fundamental',
			badVoltage ? 'Gross nominal overvoltage or undervoltage.' : ''
		),
		local,
		{
			label: 'Activity LED and series resistor',
			points: 3,
			share: Number(indicator),
			detail: indicator
				? 'LED sink path from drive rail to GPIO4 or LED1#. Blinking requires firmware or SSD support.'
				: 'No matching activity path found'
		},
		...retention(board, socket),
		...pairChecks(board, pairs)
	];

	return checks.map((item) =>
		item.share === 0 && !item.status ? { ...item, status: 'unverified' } : item
	);
}
