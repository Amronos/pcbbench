import type { Footprint } from '../../board.ts';
import { isGround, isResistor, isTwoTerminal, onNet, otherNet, readOhms } from '../../netlist.ts';
import type { Check, Severity, Status } from '../../rubric.ts';
import type { Routes } from './copper.ts';
import { distinct, hubPins, net, part, pins } from './ports.ts';

export function check(
	label: string,
	points: number,
	status: Status,
	detail: string,
	severity?: Severity
): Check {
	return {
		label,
		points,
		status,
		detail,
		share: Number(status === 'passed'),
		...(severity && { severity })
	};
}

type Buck = [
	pattern: RegExp,
	vin: number,
	sw: number,
	fb: number,
	referenceVolts: number,
	en: number,
	grounds: number[]
];

const bucks: Buck[] = [
	[/^TPS6282[23]DLC/, 7, 6, 2, 0.6, 1, [3, 5]],
	[/^TPS62826DMQ/, 6, 5, 3, 0.6, 1, [4]],
	[/^TLV62585PDRL/, 3, 2, 5, 0.6, 4, [1]],
	[/^TLV62569PDDC/, 4, 3, 6, 0.6, 1, [2]],
	[/^TPS562202DRL/, 1, 2, 6, 0.804, 5, [3]]
];

const ground = (p: Footprint, pin: number) =>
	isGround(p.pads.find((pad) => pad.number === String(pin))?.net ?? '');

export function core(parts: Footprint[], hub: Footprint | undefined, { connected, open }: Routes) {
	const checks: Check[] = [];
	const feeds = new Set<string>();

	const labels = [
		'Hub core supply',
		'Hub I/O supply',
		'25 MHz hub clock wiring',
		'Hub reset pull and PHY bias',
		'Hub boot configuration'
	];

	if (!hub || !part(hub, /^(USB7206C|VL822[- ]?Q[78])\b/i)) {
		return {
			checks: labels.map((label) => check(label, 2, 'unverified', 'No supported hub identified.')),
			feeds
		};
	}

	const usb = part(hub, /^USB7206C/i);
	const q8 = part(hub, /^VL822[- ]?Q8/i);
	const model = hubPins(hub);
	const io = net(hub, usb ? 26 : q8 ? 19 : 17);

	const bypass = (rail: string) =>
		parts.some((p) => isTwoTerminal(p, 'C') && onNet(p, rail) && isGround(otherNet(p, rail)));

	function result(
		label: string,
		nets: string[],
		evidence: string | undefined,
		unknown: string,
		fault?: string
	) {
		const opens = [...new Set(nets.filter(open))];
		const failure = opens.length ? `Open copper: ${opens.join(', ')}.` : fault;

		if (failure) return check(label, 2, 'failed', failure, 'fundamental');

		return check(label, 2, evidence ? 'passed' : 'unverified', evidence ?? unknown);
	}

	function resistance(tap: string, other?: string) {
		const matches = parts.filter(
			(p) =>
				isResistor(p) && onNet(p, tap) && (other ? onNet(p, other) : isGround(otherNet(p, tap)))
		);

		return matches.length === 1 ? readOhms(matches[0]!.value) : undefined;
	}

	function supply(label: string, min: number, max: number, numbers: number[]) {
		const supplies = pins(hub!, numbers);
		const rail = supplies[0] ?? '';
		let evidence: string | undefined;
		const required = [...supplies];

		if (
			connected(rail) &&
			supplies.every((n) => n === rail) &&
			ground(hub!, usb ? 101 : q8 ? 89 : 77) &&
			bypass(rail)
		) {
			for (const p of parts) {
				const buck = bucks.find(([pattern]) => part(p, pattern));

				if (!buck) continue;
				const [, vin, sw, fb, ref, en, grounds] = buck;
				const input = net(p, vin);
				const node = net(p, sw);
				const tap = net(p, fb);

				if (!distinct([input, node, tap, rail])) continue;

				if (!parts.some((l) => /^L\d/.test(l.ref) && onNet(l, node) && onNet(l, rail))) continue;
				required.push(input, node, tap, net(p, en));

				if (!grounds.every((pin) => ground(p, pin)) || !required.every(connected)) continue;

				const high = resistance(tap, rail);
				const low = resistance(tap);

				if (!high || !low) continue;
				const nominal = ref * (1 + high / low);

				if (nominal < min || nominal > max) continue;
				feeds.add(input);
				evidence = `${p.ref} from ${input}, ${nominal.toFixed(3)} V nominal on ${rail}, ${numbers.length} supply pins.`;
			}
		}

		checks.push(
			result(
				label,
				required,
				evidence,
				`Could not verify the ${min}–${max} V converter, divider, bypass and supply pins.`
			)
		);
	}

	if (usb) supply(labels[0]!, 1.09, 1.21, [9, 18, 25, 31, 38, 55, 78, 85, 93]);
	else
		supply(
			labels[0]!,
			1,
			1.1,
			q8
				? [5, 10, 13, 16, 29, 32, 37, 42, 54, 59, 64, 77]
				: [5, 8, 11, 14, 27, 30, 33, 36, 48, 51, 54, 67]
		);
	supply(
		labels[1]!,
		3,
		3.6,
		usb ? [26, 43, 53, 62, 67, 79, 88, 99] : q8 ? [19, 26, 52, 72, 83] : [17, 24, 46, 62, 73]
	);

	const xi = net(hub, model.clock);
	const xo = net(hub, model.clock - 1);

	const clock =
		connected(xi) &&
		parts.find(
			(p) =>
				/^Y\d/.test(p.ref) &&
				onNet(p, xi) &&
				part(p, /(?:^|[^\d.])25(?:\.0+)?\s*MHz|^X322525MSB4SI/i) &&
				(part(p, /^ASE-/)
					? usb &&
						!xo &&
						!ground(hub, 97) &&
						net(p, 3) === xi &&
						ground(p, 2) &&
						connected(io) &&
						net(p, 4) === io &&
						net(p, 1) === io
					: connected(xo) && xo !== xi && onNet(p, xo) && bypass(xi) && bypass(xo))
		);

	checks.push(
		result(
			labels[2]!,
			[xi, xo],
			clock ? `${clock.ref} on ${xi}` : undefined,
			'No routed 25 MHz loaded crystal loop or powered oscillator identified.'
		)
	);
	const reset = net(hub, model.reset);
	const bias = net(hub, usb ? 100 : q8 ? 53 : 47);
	const biasOhms = usb ? 12000 : 12400;
	const pull = parts.find((p) => isResistor(p) && onNet(p, reset) && readOhms(p.value));
	const source = pull ? otherNet(pull, reset) : '';

	// A wired-AND power-good node can feed RESET# through a second resistor.
	const released =
		source === io ||
		(connected(source) &&
			Boolean(resistance(source, io)) &&
			parts.some((p) => part(p, /^TLV62569PDDC/) && net(p, 5) === source));

	const startup =
		connected(reset) &&
		connected(io) &&
		released &&
		connected(bias) &&
		resistance(bias) === biasOhms;

	checks.push(
		result(
			labels[3]!,
			[reset, bias],
			startup ? `${reset} via ${source}, ${bias} ${biasOhms} Ω to ground.` : undefined,
			`Reset pull to ${io} or ${biasOhms} Ω PHY bias not verified.`,
			ground(hub, model.reset) ? 'Active-low reset tied to ground.' : undefined
		)
	);
	const settings = pins(hub, model.config);
	const detect = net(hub, usb ? 2 : q8 ? 49 : 43);
	const test = usb ? 24 : q8 ? 84 : 74;
	const testFault = io && net(hub, test) === io ? `TESTEN pin ${test} held high.` : undefined;

	if (usb) {
		const tests = pins(hub, [63, 64, 65]);
		const straps = [...settings, ...pins(hub, [69, 70])];
		const required = [...straps, ...tests, detect];

		const configured =
			distinct([...required, io]) &&
			required.every(connected) &&
			ground(hub, test) &&
			!ground(hub, 96) &&
			!net(hub, 96) &&
			tests.every((n) => resistance(n, io) === 10000) &&
			straps.every((n, i) => resistance(n) === (i === 0 ? 10000 : 200000)) &&
			parts.some(
				(p) =>
					p !== hub &&
					onNet(p, detect) &&
					(/^U\d/.test(p.ref) ||
						(isResistor(p) &&
							connected(otherNet(p, detect)) &&
							otherNet(p, detect) !== io &&
							!isGround(otherNet(p, detect)) &&
							resistance(detect)))
			);

		checks.push(
			result(
				labels[4]!,
				required,
				configured
					? `USB7206C ROM configuration 3, removable ports, BC off, normal test pins, ${detect} wired.`
					: undefined,
				'USB7206C ROM straps, test pins or VBUS detection not verified.',
				testFault
			)
		);
	} else {
		const flash = parts.find(
			(p) =>
				part(p, /^W25(?:X20CL|Q16JV)/) &&
				distinct(settings) &&
				pins(p, [2, 6, 5, 1]).every((n, i) => n === settings[i])
		);

		const wired =
			flash &&
			ground(hub, test) &&
			ground(flash, 4) &&
			net(flash, 8) === io &&
			[3, 7].every((pin) => net(flash, pin) === io || resistance(net(flash, pin), io)) &&
			resistance(settings[3]!, io) &&
			connected(io) &&
			connected(detect) &&
			settings.every(connected);

		checks.push(
			result(
				labels[4]!,
				[detect, ...settings],
				wired
					? `VL822 SPI routed to ${flash.ref} with CS, HOLD and WP biased high. Requires matching VIA firmware before use.`
					: undefined,
				'VL822 SPI flash, control pulls, TESTEN or VBUS detection not verified.',
				testFault
			)
		);
	}

	return { checks, feeds };
}
