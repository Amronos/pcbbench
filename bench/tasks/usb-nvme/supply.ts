import type { Board, Footprint } from '../../board.ts';
import { isResistor, onNet, otherNet, readOhms } from '../../netlist.ts';

// Package order, starting at pin 1. Optional pins still matter for hard shorts.
const rgt = 'SW SW SW PG FB AGND FSW DEF SS/TR AVIN PVIN PVIN EN VOS PGND PGND EP';

const pinouts = new Map([
	['TPS62130RGTR', rgt],
	['TPS62130ARGTR', rgt],
	['TPS62A03DRLR', 'GND SW VIN EN FB PG'],
	['TPS62827DMQR', 'EN PG FB GND SW VIN'],
	['AP61302Z6-7', 'FB GND VIN SW EN PG'],
	['TPS22975DSGR', 'VIN VIN ON VBIAS GND CT VOUT VOUT EP'],
	['TPS25200DRVR', 'OUT ILIM FAULT EN GND IN EP']
]);

const ground = (net: string) => /^(?:.*\/)?GND$/i.test(net);

function limitFault(parts: Footprint[], net: string) {
	const connected = parts.filter((p) => p.isPart && onNet(p, net));

	if (connected.length === 1) return 'missing current-limit resistor';

	if (connected.length !== 2) return;
	const r = connected.find(isResistor);

	if (!r || !ground(otherNet(r, net)) || !/^\d+(?:\.\d+)?[RkKM]?\d*$/.test(r.value)) return;
	const ohms = readOhms(r.value);

	if (ohms !== undefined && (ohms < 33000 || ohms > 1100000))
		return `${r.ref} ${r.value} outside 33–1100 kΩ`;
}

export function supplyFaults(board: Board): string[] {
	const faults: string[] = [];

	for (const part of board.parts) {
		const model = part.mpn.toUpperCase();
		const pins = pinouts.get(model)?.split(' ');

		if (!part.isPart || !pins) continue;

		const nets = pins.map((_, i) => {
			const pads = part.pads.filter((pad) => pad.number === String(i + 1));
			const first = pads[0]?.net;

			return pads.every((pad) => pad.net === first) ? first : undefined;
		});

		const inputs = nets.filter((_, i) => ['VIN', 'AVIN', 'PVIN', 'IN'].includes(pins[i]!));
		const outputs = nets.filter((_, i) => ['VOUT', 'OUT', 'VOS', 'VBIAS'].includes(pins[i]!));
		const rails = new Set([...inputs, ...outputs]);

		for (const [i, name] of pins.entries()) {
			const net = nets[i];

			if (net === undefined) continue;

			const report = (why: string) =>
				faults.push(`${part.ref} ${part.mpn} pin ${i + 1} ${name}: ${why}.`);

			if (!net || /^unconnected-\(/i.test(net)) {
				if (!['PG', 'FAULT', 'CT', 'SS/TR', 'DEF', 'FSW'].includes(name)) report('unconnected');
			} else if (ground(net)) {
				const allowed = ['GND', 'AGND', 'PGND', 'EP', 'FSW', 'DEF', 'CT', 'FAULT', 'PG'];

				if (!allowed.includes(name) || (name === 'PG' && model === 'TPS62827DMQR'))
					report(`tied to ${net}`);
			} else if (inputs.includes(net) && ['FSW', 'OUT', 'VOUT', 'VOS'].includes(name)) {
				report(`tied to input ${net}`);
			} else if (
				rails.has(net) &&
				['GND', 'AGND', 'PGND', 'EP', 'SW', 'FB', 'PG', 'FAULT', 'ILIM'].includes(name)
			) {
				report(`tied directly to supply ${net}`);
			} else if (name === 'ILIM') {
				const issue = limitFault(board.parts, net);

				if (issue) report(issue);
			}
		}
	}

	return faults;
}
