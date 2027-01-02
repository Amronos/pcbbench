import type { Board, Footprint } from '../../board.ts';
import { isGround, isPower, isResistor, onNet, otherNet, readOhms } from '../../netlist.ts';
import { distinct, hubPins, isJack, lanes, net, part, pins, typeC, vbus } from './ports.ts';

// Follow only unbranched strings. A divider, array or unknown value needs review.
function senseResistance(parts: Footprint[], ic: Footprint, bus: string) {
	let previous = ic;
	let node = net(ic, 5);
	let total = 0;
	const seen = new Set<string>();

	while (node && !seen.has(node)) {
		if (node === bus) return total;
		seen.add(node);
		const next = parts.filter((p) => p !== previous && onNet(p, node));
		const r = next[0];

		if (next.length !== 1 || !r || !isResistor(r)) return;

		if (!/^\d+(?:\.\d+)?\s*[kKMR]?\d*(?:Ω|R|ohms?)?(?:\s|$)/.test(r.value)) return;
		const ohms = readOhms(r.value);

		if (ohms === undefined) return;
		total += ohms;
		node = otherNet(r, node);
		previous = r;
	}
}

export function interfaceFaults({ parts }: Board): string[] {
	const faults: string[] = [];
	const jacks = parts.filter((p) => isJack(p) && typeC(p));
	const hub = parts.find((p) => part(p, /^(USB7206|VL822[- ]?Q[78])/i));

	for (const ic of parts) {
		const pin = (n: number) => ic.pads.find((p) => p.number === String(n))?.net ?? '';
		const fault = (detail: string) => faults.push(`${ic.ref} ${ic.mpn || ic.value}: ${detail}`);

		function open(n: number) {
			const node = pin(n);

			return !node || !parts.some((p) => p !== ic && onNet(p, node));
		}

		function supply(v: number, ...grounds: number[]) {
			if (open(v)) fault(`supply pin ${v} is open`);

			for (const g of grounds) {
				if (open(g)) fault(`ground pin ${g} is open`);
				else if (pin(g) === pin(v)) fault(`supply ${v} shorted to ground ${g}`);
			}
		}

		function input(n: number, name: string) {
			if (open(n)) fault(`${name} pin ${n} is open`);
		}

		const integrated = part(ic, /^HD3SS3220(?:I?RNH|$)/i);
		const tusb = part(ic, /^TUSB321(?:RWB|$)/i);
		const pol = part(ic, /^TPS25810/i);

		if (part(ic, /^HD3SS3212/i)) {
			supply(6, 5, 11, 20);
			input(2, 'OEn');
			input(9, 'SEL');

			if (pin(6) && pin(2) === pin(6)) fault('OEn tied high disables the mux');

			if (pin(9) && [pin(5), pin(6), pin(2)].includes(pin(9)))
				fault('SEL cannot select both banks with OEn low');
		} else if (integrated || tusb) {
			if (integrated) {
				supply(8, 13, 28);
				supply(30);

				if (pin(8) && pin(8) === pin(30)) fault('VCC33 and VDD5 shorted');

				for (const [n, v] of [
					[12, 8],
					[29, 30]
				] as const) {
					input(n, 'active-low enable');

					if (pin(v) && pin(n) === pin(v)) fault(`enable pin ${n} tied inactive`);
				}
			} else supply(12, 10);
			input(5, 'VBUS_DET');
		} else if (part(ic, /^SN74LVC1G(04|08|97)(?:DBV|$)/i)) {
			const configurable = part(ic, /^SN74LVC1G97/i);
			supply(5, configurable ? 2 : 3);
			const inputs = configurable ? [1, 3, 6] : part(ic, /^SN74LVC1G04/i) ? [2] : [1, 2];

			for (const n of inputs) input(n, 'logic input');
		} else if (part(ic, /^STM32G0B1CBT/i)) {
			supply(6, 7);
			input(4, 'VBAT');

			if (pin(7) && pin(10) === pin(7)) fault('NRST tied to VSS at power-on');
		} else if (part(ic, /^TCPP01-M12/i)) {
			supply(12, 2);
			input(6, 'VBUS_CTRL');
			input(8, 'IN_GD');
		} else if (part(ic, /^TCPP03-M20/i)) {
			input(12, 'ground');
			input(9, 'VBUS connector');
			input(14, 'CBIAS');
			input(16, 'I2C_ADD');

			if (pin(12) && pin(14) === pin(12)) fault('CBIAS shorted to ground');

			if (pin(17) && pin(17) === pin(18)) fault('SDA and SCL shorted');
		}

		if (!integrated && !tusb && !pol) continue;

		// HD3SS3220 uses DIR internally. External selectors need bias only when used.
		const output = pol ? 18 : 11;
		const node = pin(output);
		const loads = node ? parts.filter((p) => p !== ic && onNet(p, node)) : [];

		const selects = (p: Footprint) =>
			(part(p, /^HD3SS3212/i) && net(p, 9) === node) ||
			(p === hub && hubPins(p).ports.some(([, , , n]) => n && net(p, n) === node));

		if (integrated || loads.some(selects)) {
			const fixed = isGround(node) || (integrated && [8, 13, 28, 30].some((n) => pin(n) === node));

			const unpulled = loads.every((p) => {
				if (!isResistor(p)) return selects(p) || /^TP\d/.test(p.ref);
				const other = otherNet(p, node);

				return !other || isGround(other) || (readOhms(p.value) === 0 && isPower(parts, other));
			});

			if (fixed || unpulled)
				fault(`${pol ? 'POL' : 'DIR'} pin ${output} lacks the required pull-up`);
		}

		const cc = pins(ic, integrated ? [2, 1] : tusb ? [1, 2] : [11, 13]);

		if (!distinct(cc)) continue;
		const jack = jacks.find((j) => net(j, 'A5') === cc[0] && net(j, 'B5') === cc[1]);

		if (!jack) continue;

		if (!pol) {
			const r = senseResistance(parts, ic, vbus(jack));

			if (r !== undefined && (r < 855000 || r > 920000))
				fault(`VBUS_DET to ${jack.ref} is ${r} Ω, expected 855–920 kΩ`);
		}

		if (!hub || tusb) continue;

		for (const port of hubPins(hub).ports) {
			const { mux, results, selector } = lanes(parts, hub, port, jack);

			if (integrated && mux !== ic) continue;

			if (pol && (!mux || !part(mux, /^HD3SS3212/i) || !selector || selector !== net(ic, 18)))
				continue;

			// Bank zero is TX1/RX1 or port C (SEL high, TPS25810 POL released).
			if (results.length === 4 && results.every((lane) => lane.bank !== lane.face))
				fault(`${jack.ref} SuperSpeed banks reversed relative to CC orientation`);
		}
	}

	return faults;
}
