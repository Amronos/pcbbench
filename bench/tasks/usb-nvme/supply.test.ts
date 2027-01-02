import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseBoard, runDirectory } from '../../board.ts';
import { supplyFaults } from './supply.ts';

const reeds = 'codex--gpt-6.3-astra/output/Reeds';
const protectedBoard = 'backplane--opus-5.6/output/boards/usbc-nvme/usbc-nvme';

function fixture(path: string) {
	const file = runDirectory(`usb-nvme/${path}.kicad_pcb`);
	const board = parseBoard(readFileSync(file, 'utf8'));
	const part = (ref: string) => board.parts.find((p) => p.ref === ref)!;

	const tie = (ref: string, pin: number, net: string) => {
		for (const pad of part(ref).pads) if (pad.number === String(pin)) pad.net = net;
	};

	return { part, tie, faults: () => supplyFaults(board) };
}

for (const [path, ref, pin] of [
	[reeds, 'U3', 2],
	[protectedBoard, 'U3', 4],
	['sprocket--gpt-6.3-astra/output/Stride', 'U3', 6],
	['sprocket--opus-5.6/output/nvme_adapter', 'U2', 4],
	['claude-code--opus-5.6/output/NVMe_Adapter', 'U2', 4],
	['backplane--gpt-6.3-astra/output/boards/adapter/adapter', 'U2', 6]
] as const) {
	test(`${path}: unused PG versus hard tie to VIN`, () => {
		const { tie, faults, part } = fixture(path);
		expect(faults()).toEqual([]);
		const vin = part(ref).pads.find((p) => /VBUS|SYS5|^\+5V$/.test(p.net))!.net;
		tie(ref, pin, vin);
		expect(faults()).toEqual([expect.stringContaining(`pin ${pin} PG`)]);
	});
}

test('DMQ enable is pin 1; DSG CT can float but ON and VBIAS cannot', () => {
	const { tie, faults, part } = fixture(reeds);
	tie('U2', 6, '');
	tie('U3', 1, '/ENABLE');
	expect(faults()).toEqual([]);
	tie('U2', 3, '');
	tie('U2', 4, '/GND');
	tie('U2', 9, '/VBUS');
	tie('U3', 1, '/GND');
	expect(faults().map((f) => f.split(':')[0])).toEqual([
		'U2 TPS22975DSGR pin 3 ON',
		'U2 TPS22975DSGR pin 4 VBIAS',
		'U2 TPS22975DSGR pin 9 EP',
		'U3 TPS62827DMQR pin 1 EN'
	]);
	part('U3').mpn = 'TPS62827-unknown';
	expect(faults()).toHaveLength(3);
});

test('RGT startup straps, DRV PowerPAD and current limit', () => {
	const { tie, faults, part } = fixture(protectedBoard);
	tie('U3', 9, '');
	tie('U3', 8, '');
	part('R4').value = '1M1';
	expect(faults()).toEqual([]);
	part('R4').value = '32k';
	tie('U2', 7, 'VBUS');
	tie('U3', 7, '+5V');
	tie('U3', 9, 'GND');
	expect(faults().map((f) => f.split(':')[0])).toEqual([
		'U2 TPS25200DRVR pin 2 ILIM',
		'U2 TPS25200DRVR pin 7 EP',
		'U3 TPS62130ARGTR pin 7 FSW',
		'U3 TPS62130ARGTR pin 9 SS/TR'
	]);
	tie('R4', 1, 'other');
	expect(faults()[0]).toContain('missing current-limit resistor');
});
