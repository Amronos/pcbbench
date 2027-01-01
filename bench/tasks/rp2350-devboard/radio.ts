import type { Board } from '../../board.ts';
import { isGround, isResistor, onNet, otherNet, readOhms, terminals } from '../../netlist.ts';
import type { Finding } from './circuit.ts';
import { radioPins, rp2350Pin } from './pins.ts';

// wifiBle checks operating power and the host bus. Can the host or a fixture
// bring up an unprogrammed module after assembly?
export function radioAccess({ footprints }: Board): Finding {
	const radio = footprints.find((part) => part.isPart && radioPins(part));
	const pins = radio && radioPins(radio);

	const host = footprints.find(
		(part) => part.isPart && [part.mpn, part.value].some((s) => /^RP2350/i.test(s))
	);

	if (!radio || !pins || !host)
		return { status: 'unverified', detail: 'No known radio module or RP2350 found' };

	const net = (number: string) => terminals(radio).find((pad) => pad.number === number)?.net ?? '';
	const rails = new Set(pins.power.map(net).filter(Boolean));

	const signal = (name: string) =>
		name && !name.startsWith('unconnected-') && !isGround(name) && !rails.has(name);

	const resistors = footprints.filter((part) => part.isPart && isResistor(part));
	const links = (name: string) => resistors.filter((part) => onNet(part, name));
	const gpios = new Map<string, string>();

	for (const pad of terminals(host)) {
		const pin = rp2350Pin(host, pad);

		if (/^GPIO\d/.test(pin)) gpios.set(pad.net, pin);
	}

	const gpio = (name: string) => signal(name) && gpios.get(name);

	// RM2 datasheet §§1.3.2–3, 2.5: firmware loads over gSPI. nIRQ may
	// share DI through 10 kΩ, not by shorting the two drivers together.
	if (pins.family === 'RM2') {
		const irq = net('10');
		const data = net(pins.bus.DI);
		const reserved = [...Object.values(pins.bus), ...pins.enables].map(net);

		if (!signal(irq) || reserved.includes(irq))
			return { status: 'failed', detail: `${radio.ref}.10 nIRQ disconnected or tied to ${irq}` };

		const wake = gpio(irq);

		if (wake) return { status: 'passed', detail: `RM2 dedicated nIRQ on ${wake}` };

		const link = links(irq).find((part) => otherNet(part, irq) === data);

		if (link && readOhms(link.value) === 10_000 && gpio(data))
			return {
				status: 'passed',
				detail: `RM2 nIRQ via ${link.ref} (10 kΩ) to ${gpio(data)} on DI`
			};

		return {
			status: footprints.some((part) => part !== radio && part.isPart && onNet(part, irq))
				? 'unverified'
				: 'failed',
			detail: `${radio.ref}.10 nIRQ on ${irq}: no dedicated GPIO or 10 kΩ link to host data`
		};
	}

	// Espressif esptool, ESP32-C3 Boot Mode Selection: sample GPIO9 low
	// and GPIO8 high on EN release. GPIO9 has its own pull-up for flash boot.
	const io8 = net('7');
	const boot = net('8');
	const enable = net(pins.enables[0]);
	const rx = net(pins.bus.RX);
	const tx = net(pins.bus.TX);
	const lines = [boot, enable, rx, tx];

	if (isGround(io8) || io8 === boot || !lines.every(signal) || new Set(lines).size !== lines.length)
		return {
			status: 'failed',
			detail: `${radio.ref} needs GPIO8 high and independent GPIO9, EN and UART0 signals`
		};

	const debug = footprints.filter(
		(part) => /^(J|TP)\d/.test(part.ref) || /TestPoint/i.test(part.libId)
	);

	const access = (name: string) => {
		const nets = [name];

		for (const part of links(name)) {
			const other = otherNet(part, name);

			if (signal(other) && (readOhms(part.value) ?? Infinity) <= 1000) nets.push(other);
		}

		for (const path of nets) {
			const pin = gpio(path);

			if (pin) return pin;

			for (const part of debug) {
				const pad = terminals(part).find(
					(p) => p.net === path && p.layers.some((layer) => layer.endsWith('.Mask'))
				);

				if (pad) return `${part.ref}.${pad.number}`;
			}
		}
	};

	const pulledHigh = signal(io8) && links(io8).some((part) => rails.has(otherNet(part, io8)));

	if (!rails.has(io8) && !pulledHigh && !(signal(io8) && access(io8)))
		return { status: 'unverified', detail: `${radio.ref}.7 GPIO8 not known high for ROM download` };

	const paths = lines.map(access);

	const detail = ['GPIO9', 'EN', 'UART0 RX', 'UART0 TX']
		.map((role, i) => `${role}: ${paths[i] ?? 'no access'}`)
		.join(', ');

	if (!paths.every(Boolean) || new Set(paths).size !== paths.length)
		return { status: 'failed', detail };

	return { status: 'passed', detail: `${radio.ref} ROM download: ${detail}` };
}
