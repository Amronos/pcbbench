import type { Board, Footprint } from '../../board.ts';
import { onNet, terminals } from '../../netlist.ts';
import { radioPins, rp2350Pin } from './pins.ts';

const partNumber = (part: Footprint) => (part.mpn || part.value).trim().toUpperCase();

function net(part: Footprint, number: string) {
	const name = part.pads.find((pad) => pad.number === number)?.net;

	return name && !name.startsWith('unconnected-') ? name : '';
}

// RP2350 §9.3: Bank 0 comes up pulled low. Only conclude that bias is missing
// when the select goes straight to the GPIO and there is no third endpoint.
function checkSelect(board: Board, host: Footprint, ram: Footprint) {
	const cs = net(ram, '1');

	if (!cs) return;

	const gpio = terminals(host).find(
		(pad) => pad.net === cs && /^GPIO\d/.test(rp2350Pin(host, pad))
	);

	if (!gpio) return;

	const clock = net(ram, '6');

	if (
		!clock ||
		!terminals(host).some((pad) => pad.net === clock && rp2350Pin(host, pad) === 'QSPI_SCLK')
	)
		return;

	if (terminals(host).filter((pad) => pad.net === cs).length !== 1) return;

	if (terminals(ram).filter((pad) => pad.net === cs).length !== 1) return;

	for (const part of board.footprints) {
		if (part === host || part === ram || !onNet(part, cs)) continue;

		if (part.isPart || !/TestPoint/i.test(part.libId)) return;
	}

	return `${ram.ref}.1 CE# on ${host.ref}.${gpio.number} (${cs}) lacks the external pull-up required at reset`;
}

export function deviceFaults(board: Board): string[] {
	const faults: string[] = [];
	const parts = board.footprints.filter((part) => part.isPart);

	const sockets = parts.filter(
		(part) =>
			/USB/i.test(`${part.libId} ${part.value}`) &&
			['A6', 'A7', 'B6', 'B7'].every((id) => net(part, id))
	);

	const rams = parts.filter((part) => /^APS6404L-3SQR-(SN|ZR)$/.test(partNumber(part)));

	for (const part of parts) {
		const mpn = partNumber(part);
		const small = /^(RP2350A|SC1509\(13\))$/.test(mpn);

		if (small || /^(RP2350B|SC1510-A4)$/.test(mpn)) {
			const count = small ? 60 : 80;
			const numbers = new Set(terminals(part).map((pad) => pad.number));
			const opposite = small ? 80 : 60;

			if (
				numbers.size === opposite + 1 &&
				new RegExp(`QFN-?${opposite}\\b`, 'i').test(part.libId)
			) {
				faults.push(`${part.ref} ${mpn} requires QFN-${count}, found QFN-${opposite} plus EP`);
				continue;
			}

			for (const pad of terminals(part)) {
				const pin = rp2350Pin(part, pad);

				if (pin !== 'USB_DP' && pin !== 'USB_DM') continue;

				const contact = pin === 'USB_DP' ? 'A6' : 'A7';
				const socket = sockets.find((socket) => net(socket, contact) === pad.net);

				if (socket)
					faults.push(
						`${part.ref}.${pad.number} ${pin} directly on ${socket.ref}.${contact} without required 27 Ω series termination`
					);
			}

			for (const ram of rams) {
				const fault = checkSelect(board, part, ram);

				if (fault) faults.push(fault);
			}
		}

		if (rams.includes(part) || /^(W25Q128JV[SP]IQ|W25Q64JVSSIQ)$/.test(mpn)) {
			const signals = new Map<string, string>();

			// Standalone PSRAM can use ordinary SPI with IO2 and IO3 unused.
			const ids = rams.includes(part) ? ['1', '2', '5', '6'] : ['1', '2', '3', '5', '6', '7'];

			for (const id of ids) {
				const name = net(part, id);

				if (!name) continue;

				const other = signals.get(name);

				if (other) faults.push(`${part.ref} quad bus pins ${other} and ${id} shorted on ${name}`);
				signals.set(name, id);
			}
		}

		const pins = radioPins(part);

		if (pins?.family === 'RM2') {
			const data = net(part, pins.bus.DI);

			if (data && data === net(part, pins.bus.DO))
				faults.push(`${part.ref} RM2 DI and DO shorted on ${data} without output isolation`);
		}

		if (pins?.family === 'C3') {
			const enable = net(part, pins.enables[0]);
			const isolated = !board.footprints.some((other) => other !== part && onNet(other, enable));

			if (!enable || (isolated && terminals(part).filter((pad) => pad.net === enable).length === 1))
				faults.push(`${part.ref}.2 EN floating, ESP32-C3 requires a defined enable level`);
		}
	}

	return faults;
}
