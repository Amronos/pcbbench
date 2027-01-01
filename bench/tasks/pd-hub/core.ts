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

type Buck = [pattern: RegExp, vin: number, sw: number, fb: number, referenceVolts: number];

const bucks: Buck[] = [
	[/^TPS6282[23]/, 7, 6, 2, 0.6],
	[/^TPS62826/, 6, 5, 3, 0.6],
	[/^TLV62585/, 3, 2, 5, 0.6],
	[/^TLV62569P/, 4, 3, 6, 0.6],
	[/^TPS562202/, 1, 2, 6, 0.8]
];

export function core(parts: Footprint[], hub: Footprint | undefined, { connected }: Routes) {
	const checks: Check[] = [];
	const feeds = new Set<string>();
	const usb = hub && part(hub, /^USB7206/i);
	const q8 = hub && part(hub, /^VL822[- ]?Q8/i);
	const model = hub && hubPins(hub);

	function resistance(tap: string, other?: string) {
		const matches = parts.filter(
			(p) =>
				isResistor(p) && onNet(p, tap) && (other ? onNet(p, other) : isGround(otherNet(p, tap)))
		);

		return matches.length === 1 ? readOhms(matches[0]!.value) : undefined;
	}

	function supply(label: string, target: number, numbers: number[]) {
		const supplies = hub ? pins(hub, numbers) : [];
		const rail = supplies[0] ?? '';
		let evidence: string | undefined;

		if (
			connected(rail) &&
			supplies.every((n) => n === rail) &&
			parts.some((p) => isTwoTerminal(p, 'C') && onNet(p, rail) && isGround(otherNet(p, rail)))
		) {
			for (const p of parts) {
				const buck = bucks.find(([pattern]) => part(p, pattern));

				if (!buck) continue;
				const [, vin, sw, fb, ref] = buck;
				const input = net(p, vin);
				const node = net(p, sw);
				const tap = net(p, fb);

				if (!distinct([input, node, tap, rail]) || ![input, node, tap].every(connected)) continue;

				if (!parts.some((l) => /^L\d/.test(l.ref) && onNet(l, node) && onNet(l, rail))) continue;

				const high = resistance(tap, rail);
				const low = resistance(tap);

				if (!high || !low) continue;
				const nominal = ref * (1 + high / low);

				if (Math.abs(nominal - target) > target * 0.05) continue;
				feeds.add(input);
				evidence = `${p.ref} from ${input}, ${nominal.toFixed(3)} V nominal on ${rail}, ${numbers.length} supply pins.`;
			}
		}

		checks.push(
			check(
				`Hub ${label} supply`,
				2,
				evidence ? 'passed' : 'unverified',
				evidence ?? `Could not verify the ${target} V converter, divider, bypass and supply pins.`
			)
		);
	}

	if (usb) {
		supply('core', 1.15, [9, 18, 25, 31, 38, 55, 78, 85, 93]);
		supply('I/O', 3.3, [26, 43, 53, 62, 67, 79, 81, 82, 88, 99]);
	} else if (q8) {
		supply('core', 1.05, [5, 10, 13, 16, 29, 32, 37, 42, 54, 59, 64, 77]);
		supply('I/O', 3.3, [19, 26, 52, 72, 83]);
	} else {
		supply('core', 1.05, [5, 8, 11, 14, 27, 30, 33, 36, 48, 51, 54, 67]);
		supply('I/O', 3.3, [17, 24, 46, 62, 73]);
	}

	const xi = hub && model ? net(hub, model.clock) : '';
	const xo = hub && model ? net(hub, model.clock - 1) : '';

	const clock =
		connected(xi) &&
		parts.find(
			(p) =>
				/^Y\d/.test(p.ref) &&
				onNet(p, xi) &&
				(/25\s*(?:\.0+)?\s*MHz|X322525MSB4SI/i.test(p.mpn) || /25\s*MHz/i.test(p.value)) &&
				((connected(xo) && xo !== xi && onNet(p, xo)) ||
					(part(p, /^ASE-/) && net(p, 3) === xi && connected(net(p, 4))))
		);

	checks.push(
		check(
			'25 MHz hub clock wiring',
			2,
			clock ? 'passed' : 'unverified',
			clock ? `${clock.ref} on ${xi}` : 'No routed 25 MHz crystal loop or oscillator identified.'
		)
	);
	const reset = hub && model ? net(hub, model.reset) : '';
	const bias = hub ? net(hub, usb ? 100 : q8 ? 53 : 47) : '';

	const startup =
		connected(reset) &&
		parts.some((p) => isResistor(p) && onNet(p, reset) && connected(otherNet(p, reset))) &&
		connected(bias) &&
		resistance(bias) === (usb ? 12000 : 12400);

	checks.push(
		check(
			'Hub reset pull and PHY bias',
			2,
			startup ? 'passed' : 'unverified',
			startup ? `${reset}, ${bias}` : 'Reset pull or bias resistor not verified.'
		)
	);
	const settings = hub && model ? pins(hub, model.config) : [];

	const strapped =
		usb &&
		distinct(settings) &&
		settings.every((n, i) => connected(n) && resistance(n) === [10000, 200000, 200000][i]);

	checks.push(
		check(
			'Hub boot configuration',
			2,
			strapped ? 'passed' : 'unverified',
			strapped
				? 'USB7206 strap pins 21-23 have 10/200/200 kΩ to ground.'
				: 'No verified boot straps or matching flash contents. A routed SPI memory alone is insufficient.',
			'fundamental'
		)
	);

	return { checks, feeds };
}
