import type { Board } from '../../board.ts';
import { isTwoTerminal, onNet, otherNet } from '../../netlist.ts';

// Package pin order, starting at 1. ? permits an open. NC must float.
const dlc = 'EN FB AGND? NC? PGND SW VIN PG?';

const pinouts = new Map([
	['TPS62822DLCR', dlc],
	['TPS62823DLCR', dlc],
	['TPS62826DMQR', 'EN PG? FB GND SW VIN'],
	['TLV62569PDDCR', 'EN GND SW VIN PG? FB'],
	['TLV62585PDRLR', 'GND SW VIN EN FB PG?'],
	['TPS562202DRLR', 'VIN SW GND BOOT EN FB'],
	['TPS56637RPAR', 'EN? FB AGND PG? NC SW BOOT VIN PGND MODE?'],
	['LM61460AANRJRR', 'BIAS VCC AGND FB PG? RT EN VIN PGND SW PGND VIN RBOOT? BOOT'],
	['LM61480RPHR', 'PGND VIN RBOOT BOOT BIAS VCC FB AGND RT RESET? SPSP SYNC EN VIN PGND SW'],
	[
		'LM76005RNPR',
		'SW SW SW SW SW BOOT NC VCC BIAS RT? SS? FB AGND AGND AGND PG? SYNC EN GND VIN VIN VIN NC PGND PGND PGND GND GND GND GND EP'
	],
	[
		'TPS552882RPMR',
		'DR1L DR1H VIN EN PG? CC? DITH FSW PGND AGND VOUT ISP ISN FB MODE CDC? ILIM COMP VCC BOOT2 SW2 BOOT1 SW1 PGND SW2 VOUT'
	]
]);

const ground = /^(?:[AP]?GND|EP)\??$/;
const separate = /^(?:VIN|VOUT|SW[12]?|BOOT[12]?|VCC|FB|DR1[HL])$/;

export function converterFaults(board: Board): string[] {
	const faults: string[] = [];

	for (const ic of board.parts) {
		const model = (ic.mpn || ic.value).trim().toUpperCase();
		const pinout = pinouts.get(model);

		if (!pinout) continue;
		const roles = pinout.split(' ');

		const grounds = new Set(
			ic.pads.filter((p) => ground.test(roles[Number(p.number) - 1] ?? '')).map((p) => p.net)
		);

		const nodes = new Map<string, string>();
		const switches = new Map<string, string>();
		const boots = new Map<string, string>();

		for (const [i, role] of roles.entries()) {
			const pin = String(i + 1);
			const name = role.replace(/\?$/, '');
			const label = `${ic.ref}.${pin} (${model} ${name})`;

			const nets = new Set(
				ic.pads
					.filter((p) => p.number === pin && p.net && !/^unconnected-/i.test(p.net))
					.map((p) => p.net)
			);

			if (nets.size > 1) {
				faults.push(`${label} bridges ${[...nets].join(' and ')}`);
				continue;
			}

			const [net] = nets;

			if (!net) {
				if (!role.endsWith('?') && role !== 'NC') faults.push(`${label} is open`);
				continue;
			}

			const shared = ic.pads.some((p) => p.number !== pin && p.net === net);
			const external = board.footprints.some((p) => p !== ic && onNet(p, net));

			if (role === 'NC' && (external || shared)) {
				faults.push(`${label} must float, connected to ${net}`);
			}

			const grounded = /^(?:.*\/)?[AP]?GND$/i.test(net) || grounds.has(net);

			const mustRise = name === 'EN' || name === 'SS' || (name === 'RT' && model !== 'LM61480RPHR');

			const previous = nodes.get(net);

			if (grounded && (separate.test(name) || mustRise)) faults.push(`${label} is grounded`);
			else if (previous && previous !== name && separate.test(name)) {
				faults.push(`${label} shorts ${previous} on ${net}`);
			} else if (!external && (role === 'FB' || (role === 'EN' && !shared))) {
				faults.push(`${label} has no external connection on ${net}`);
			}

			if (separate.test(name)) nodes.set(net, name);

			if (name.startsWith('SW')) switches.set(name, net);

			if (name.startsWith('BOOT')) boots.set(name, net);
		}

		for (const [name, net] of boots) {
			const sw = switches.get(name.replace('BOOT', 'SW'));
			const loads = board.footprints.filter((p) => p !== ic && onNet(p, net));

			// A series boot resistor or other intervening network needs manual review.
			if (sw && loads.every((p) => isTwoTerminal(p, 'C') && otherNet(p, net) !== sw)) {
				faults.push(`${ic.ref} (${model}) lacks a ${name} capacitor from ${net} to ${sw}`);
			}
		}
	}

	return faults;
}
