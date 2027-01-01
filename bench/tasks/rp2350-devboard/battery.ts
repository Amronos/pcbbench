import type { Board, Footprint } from '../../board.ts';
import { isGround, isResistor, onNet, otherNet, readOhms, terminals } from '../../netlist.ts';
import { worst } from '../../rubric.ts';
import { chargeSettings } from './charge.ts';
import type { CircuitRefs, Finding } from './circuit.ts';
import { findCharger } from './pins.ts';

const fail = (detail: string): Finding => ({ status: 'failed', detail });
const unknown = (detail: string): Finding => ({ status: 'unverified', detail });
const pass = (detail: string): Finding => ({ status: 'passed', detail });
const net = (part: Footprint, pin: string) => part.pads.find((p) => p.number === pin)?.net ?? '';
const open = (name: string) => !name || name.startsWith('unconnected-');

export function battery(board: Board, refs: CircuitRefs): Finding {
	const parts = board.footprints.filter((part) => part.isPart);
	const charger = parts.find((part) => part.ref === refs.charger);
	const config = findCharger(charger?.mpn ?? '');

	if (!charger || !config) return unknown('No fitted charger with a known pinout');

	const pin = (number: string) => net(charger, number);
	const input = pin(config.pins.input);
	const bat = pin(config.pins.battery);
	const sys = pin(config.pins.system);
	const rails = [input, bat, sys];

	if (rails.some(open) || rails.some(isGround) || new Set(rails).size !== rails.length)
		return fail(`${charger.ref} needs distinct live rails: IN=${input}, BAT=${bat}, SYS=${sys}`);

	const bq2407 = config.family === 'BQ2407x';
	const settings = chargeSettings(parts, charger, config);
	const ground = pin(bq2407 ? '8' : '5');
	const resistors = parts.filter(isResistor);
	const pulls = (name: string) => resistors.filter((part) => onNet(part, name));

	function pullOhms(name: string, rail: string) {
		if (open(name)) return Infinity;

		if (name === rail) return 0;
		const [resistor, extra] = pulls(name);

		if (!resistor || extra || otherNet(resistor, name) !== rail) return Infinity;

		return readOhms(resistor.value) ?? Infinity;
	}

	function connector(): Finding {
		const [jack, extra] = parts.filter((part) => /^[BS]2B-PH-/i.test(part.mpn));

		if (!jack || extra) return unknown('Cannot identify a unique two-pin JST-PH battery connector');
		const contacts = jack.pads.filter((pad) => ['1', '2'].includes(pad.number));

		if (new Set(contacts.map((pad) => pad.number)).size !== 2)
			return unknown(`${jack.ref} contact numbering unknown`);
		const first = net(jack, '1');
		const second = net(jack, '2');

		if (first === second || contacts.some((p) => open(p.net) || p.net === input || p.net === sys))
			return fail(`${jack.ref} battery contacts on ${first} and ${second}`);

		// High-side PMOS or low-side NMOS, with the body diode conducting at cell insertion.
		const contact = (rail: string, mosfet: RegExp, gatePull: string) =>
			contacts.find(
				({ net: drain }) =>
					drain === rail ||
					parts.some(
						(q) =>
							mosfet.test(q.mpn) &&
							net(q, '3') === drain &&
							net(q, '2') === rail &&
							pullOhms(net(q, '1'), gatePull) <= 100_000
					)
			);

		const positive = contact(bat, /^AO3401A/i, ground);
		const negative = contact(ground, /^AO3400A/i, bat);

		if (!positive || !negative || positive === negative) {
			const isolated = contacts.find(
				(p) => !parts.some((part) => part !== jack && onNet(part, p.net))
			);

			if (isolated) return fail(`${jack.ref}.${isolated.number} isolated`);

			return unknown(`Cannot trace both ${jack.ref} contacts to BAT and GND`);
		}

		// JST-PH specifies no LiPo polarity. Only contradict an explicit pin assignment.
		const detail = `${jack.ref}.${positive.number} + to ${bat}, ${jack.ref}.${negative.number} - to ${ground}`;

		return /^(B|BAT|BATT)?-(?:_\d+)?$/i.test(positive.pinFunction) ||
			/^(B|BAT|BATT)?\+(?:_\d+)?$/i.test(negative.pinFunction)
			? { ...fail(`${detail}, reversed relative to pin functions`), impact: 'catastrophic' }
			: pass(detail);
	}

	const usbOnly = (): Finding => {
		const usb = parts.find((part) => part.ref === refs.usbC);

		if (!usb) return unknown('USB only: no USB-C reference');
		const vbus = terminals(usb).filter((p) => /[AB](4|9)(?!\d)/.test(p.number));

		if (vbus.some((p) => [bat, sys, ground].includes(p.net)))
			return fail(`USB only: ${usb.ref} VBUS bypasses charger IN`);

		if (!vbus.length || vbus.some((p) => p.net !== input))
			return unknown(`USB only: cannot trace VBUS directly to ${input}`);

		if (!usb.pads.some((p) => /[AB]1(2)?(?!\d)/.test(p.number) && p.net === ground))
			return unknown(`USB only: check return to ${ground}`);

		const path = `5 V USB, cell disconnected or discharged (2.5 V): ${input} → ${sys}`;
		const startup = settings.startup();

		if (config.family === 'BQ25185' || startup.status !== 'passed')
			return { ...startup, detail: `${path}, ${startup.detail}` };

		// BQ2407x EN inputs have internal pull-downs. BAT is not a reliable high without a cell.
		const level = (name: string) => {
			if (open(name)) return 'unknown';

			if (pullOhms(name, ground) <= 100_000) return 'low';

			if (pullOhms(name, sys) <= 10_000 || pullOhms(name, input) <= 10_000) return 'high';
			const divider = pulls(name);

			// A 1:1 divider from 5 V clears VIH (1.4 V) even with the internal pull-down.
			if (divider.length !== 2 || !divider.every((r) => readOhms(r.value) === 10_000))
				return 'unknown';
			const ends = divider.map((r) => otherNet(r, name));

			return ends.includes(ground) && ends.includes(input) ? 'high' : 'unknown';
		};

		const en1 = level(pin(config.pins.en1));
		const en2 = level(pin(config.pins.en2));
		const detail = `${path}, EN1 ${en1}, EN2 ${en2}`;

		if (en1 === 'high' && en2 === 'high') return fail(`${detail} selects suspend`);

		if (en1 === 'unknown' || en2 === 'unknown') return unknown(detail);

		if (en2 === 'high') {
			const ilim = settings.limit;

			return ilim !== undefined && ilim >= 1100 && ilim <= 8000
				? pass(`${detail} selects ILIM ${ilim} Ω`)
				: unknown(`${detail}, check ILIM`);
		}

		return en1 === 'high'
			? pass(`${detail} selects USB500`)
			: unknown(`${detail} limits input to 100 mA`);
	};

	const batteryOnly = (): Finding => {
		const path = `USB removed, 3.7 V cell: ${bat} → ${sys}`;

		if (!bq2407) {
			// A sustained low arms factory mode while VBUS is still present.
			if (pullOhms(pin(config.pins.ts), ground) === 0)
				return fail(`${path} blocked by TS/MR low for 10 s before removal`);

			return pass(`${path}; at 2.5 V BUVLO disconnects BAT`);
		}

		if (/^BQ2407[59]/i.test(charger.mpn)) {
			const off = pin('15');

			if (open(off) || off === bat || off === sys)
				return fail(`${path} blocked by SYSOFF (internal pull-up)`);

			if (pullOhms(off, ground) > 100_000) return unknown(`${path}, check SYSOFF on ${off}`);
		}

		return pass(`${path}; no pack undervoltage cutoff assumed`);
	};

	const checks = [connector(), usbOnly(), batteryOnly()];

	if (open(ground) || rails.includes(ground)) checks.push(fail(`${charger.ref} VSS on ${ground}`));
	else if (!isGround(ground)) checks.push(unknown(`Check ${charger.ref} VSS on ${ground}`));

	if (bq2407 && (pin('3') !== bat || pin('11') !== sys))
		checks.push(fail(`${charger.ref} BAT 2/3 or OUT 10/11 not paired`));

	return {
		status: worst(checks.map((check) => check.status)),
		impact: checks.find((check) => check.impact)?.impact,
		detail: checks.map((check) => check.detail).join('; ')
	};
}
