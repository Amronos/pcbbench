import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseBoard, runDirectory, type Board } from '../../board.ts';
import { CIRCUIT_LABELS, checkCircuit, type CircuitRefs } from './circuit.ts';

const archived = (run: string, file: string, refs: CircuitRefs) => ({
	board: parseBoard(
		readFileSync(`${runDirectory(`rp2350-devboard/${run}`)}/output/${file}`, 'utf8')
	),
	refs
});

const sprocket = archived('sprocket--opus-5.5', 'rp2350-devboard.kicad_pcb', {
	rp2350: 'U1',
	usbC: 'J1',
	charger: 'U5',
	flash: ['U2'],
	psram: ['U3'],
	qwiic: ['J4'],
	rgbLed: ['D3']
});

const backplane = archived('backplane--opus-5.5', 'boards/rp2350-dev/rp2350-dev.kicad_pcb', {
	rp2350: 'U4',
	usbC: 'J1',
	charger: 'U2',
	flash: ['U5'],
	psram: ['U6'],
	qwiic: ['J5'],
	rgbLed: ['D2']
});

const statuses = ({ board, refs }: { board: Board; refs: CircuitRefs }) =>
	Object.values(checkCircuit(board, refs)).map((finding) => finding.status);

// The Sprocket board with pads, keyed by reference and pad number, moved to other nets.
const rewired = (nets: Record<string, string>) => ({
	...sprocket,
	board: {
		...sprocket.board,
		footprints: sprocket.board.footprints.map((footprint) => ({
			...footprint,
			pads: footprint.pads.map((pad) => ({
				...pad,
				net: nets[`${footprint.ref}.${pad.number}`] ?? pad.net
			}))
		}))
	}
});

test('both archived boards pass every circuit check', () => {
	const passing = Array(CIRCUIT_LABELS.size).fill('passed');

	expect(statuses(sprocket)).toEqual(passing);
	expect(statuses(backplane)).toEqual(passing);
});

test('PSRAM chip select resolves to GPIO0 without MCU pin functions', () => {
	const { board, refs } = archived('sprocket--gpt-6.3-astra', 'Kestrel.kicad_pcb', {
		rp2350: 'U1',
		usbC: 'J1',
		charger: 'U10',
		flash: ['U2'],
		psram: ['U3'],
		qwiic: ['J21'],
		rgbLed: ['D20']
	});

	const { psram } = checkCircuit(board, refs);

	expect(psram.status).toBe('passed');
	expect(psram.detail).toContain('CS on GPIO0');
});

test.each([
	['usbPower', 'failed', { 'J1.A4': 'GND' }],
	['usbPower', 'failed', { 'J1.A1': '+3V3' }],
	[
		'usbData',
		'failed',
		{ 'J1.A6': 'USB_DM', 'J1.B6': 'USB_DM', 'J1.A7': 'USB_DP', 'J1.B7': 'USB_DP' }
	],
	['usbData', 'failed', { 'J1.B6': 'unconnected-(J1-D+-PadB6)' }],
	['usbCc', 'failed', { 'J1.B5': '/USB & Power/CC1' }],
	['usbCc', 'unverified', { 'U7.2': '/USB & Power/CC1' }],
	['supplies', 'failed', { 'U1.6': '+3V3' }],
	['supplies', 'unverified', { 'U1.23': '+1V1_B', 'C8.1': '+1V1_B' }],
	['coreRegulator', 'unverified', { 'L1.2': 'unconnected-(L1-Pad2)' }],
	['flash', 'failed', { 'U2.2': 'QSPI_SD2', 'U2.3': 'QSPI_SD1' }],
	['psram', 'failed', { 'U3.1': 'SD_DET' }],
	['charger', 'failed', { 'U5.4': 'VSYS' }],
	['charger', 'failed', { 'U5.1': 'unconnected-(U5-TS-Pad1)' }],
	['qwiic', 'unverified', { 'J4.3': 'GP5_SCL', 'J4.4': 'GP4_SDA' }],
	['rgbLed', 'failed', { 'D3.1': 'RGB_DIN', 'D3.3': 'unconnected-(D3-DIN-Pad3)' }]
] as const)('%s is %s after rewiring %o', (check, status, nets) => {
	const { board, refs } = rewired(nets);

	expect(checkCircuit(board, refs)[check].status).toBe(status);
});
