import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseBoard, runDirectory, type Board } from '../../board.ts';
import { deviceFaults } from './devices.ts';

function archive(run: string, file: string) {
	const path = `${runDirectory(`rp2350-devboard/${run}`)}/output/${file}.kicad_pcb`;

	return parseBoard(readFileSync(path, 'utf8'));
}

const lumen = archive('sprocket--gpt-6.3-astra', 'Lumen');
const kestrel = archive('sprocket--opus-5.6', 'kestrel');

function rewire(board: Board, nets: Record<string, string>) {
	const footprints = board.footprints.map((part) => ({
		...part,
		pads: part.pads.map((pad) => ({
			...pad,
			net: nets[`${part.ref}.${pad.number}`] ?? pad.net
		}))
	}));

	return deviceFaults({ ...board, footprints });
}

test('all six archived designs have no confirmed additional device faults', () => {
	for (const board of [
		lumen,
		kestrel,
		archive('backplane--gpt-6.3-astra', 'boards/Orbit/Orbit'),
		archive('backplane--opus-5.6', 'boards/rp2350-devboard/rp2350-devboard'),
		archive('claude-code--opus-5.6', 'kestrel2350'),
		archive('codex--gpt-6.3-astra', 'Kestrel')
	])
		expect(deviceFaults(board)).toEqual([]);
});

test('a Bank 0 select alone cannot hold shared PSRAM deselected at reset', () => {
	const footprints = lumen.footprints.filter((part) => part.ref !== 'R4');
	expect(deviceFaults({ ...lumen, footprints })).toEqual([expect.stringContaining('CE#')]);
	expect(rewire({ ...lumen, footprints }, { 'U3.6': 'PIO_CLK' })).toEqual([]);
});

test('shorts on the device side of series links and missing USB termination', () => {
	expect(rewire(lumen, { 'U2.3': '/Q3', 'U3.5': '/Q1', 'U1.52': '/USB_D+' })).toEqual(
		expect.arrayContaining([
			expect.stringContaining('U2 quad'),
			expect.stringContaining('U3 quad'),
			expect.stringContaining('USB_DP')
		])
	);
});

test('radio output isolation and enable are physical requirements', () => {
	expect(rewire(kestrel, { 'U7.6': 'WL_DATA' })).toEqual([expect.stringContaining('DI and DO')]);
	expect(rewire(lumen, { 'U70.2': 'lone_net' })).toEqual([expect.stringContaining('EN floating')]);
});

test('the footprint cannot silently select the wrong MCU pin table', () => {
	const footprints = lumen.footprints.map((part) =>
		part.ref === 'U1' ? { ...part, mpn: 'RP2350B' } : part
	);

	expect(deviceFaults({ ...lumen, footprints })).toEqual([
		expect.stringContaining('requires QFN-80')
	]);
});
