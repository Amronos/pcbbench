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

const sprocket = archived('sprocket--gpt-6.3-astra', 'Kestrel.kicad_pcb', {
	rp2350: 'U1',
	usbC: 'J1',
	charger: 'U10',
	flash: ['U2'],
	psram: ['U3'],
	qwiic: ['J21'],
	rgbLed: ['D20']
});

const backplane = archived('backplane--opus-5.6', 'boards/kestrel/kestrel.kicad_pcb', {
	rp2350: 'U1',
	usbC: 'J1',
	charger: 'U2',
	flash: ['U5'],
	psram: ['U6'],
	qwiic: ['J4'],
	rgbLed: ['D3']
});

const statuses = ({ board, refs }: { board: Board; refs: CircuitRefs }) =>
	Object.values(checkCircuit(board, refs)).map((finding) => finding.status);

// The Backplane board with pads, keyed by reference and pad number, moved to other nets.
const rewired = (nets: Record<string, string>) => ({
	...backplane,
	board: {
		...backplane.board,
		footprints: backplane.board.footprints.map((footprint) => ({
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
		flash: [],
		psram: ['U3'],
		qwiic: [],
		rgbLed: []
	});

	const { psram } = checkCircuit(board, refs);

	expect(psram.status).toBe('passed');
	expect(psram.detail).toContain('CS on GPIO0');
});

test('USB data reaches the MCU across separate nets on each side of an ESD array', () => {
	const { board, refs } = archived('sprocket--opus-5.6', 'rp2350-devboard.kicad_pcb', {
		rp2350: 'U1',
		usbC: 'J1',
		flash: [],
		psram: [],
		qwiic: [],
		rgbLed: []
	});

	expect(checkCircuit(board, refs).usbData.status).toBe('passed');
});

test.each([
	['usbPower', 'failed', { 'J1.A4': 'GND' }],
	['usbPower', 'failed', { 'J1.A1': '+3V3' }],
	[
		'usbData',
		'failed',
		{ 'J1.A6': 'USB_D-', 'J1.B6': 'USB_D-', 'J1.A7': 'USB_D+', 'J1.B7': 'USB_D+' }
	],
	['usbData', 'failed', { 'J1.B6': 'unconnected-(J1-D+-PadB6)' }],
	['usbCc', 'failed', { 'J1.B5': 'Net-(J1-CC1)' }],
	['usbCc', 'unverified', { 'U8.2': 'Net-(J1-CC1)' }],
	['supplies', 'failed', { 'U1.6': '+3V3' }],
	['supplies', 'unverified', { 'U1.23': '+1V1_B', 'C24.1': '+1V1_B' }],
	['coreRegulator', 'unverified', { 'L2.2': 'unconnected-(L2-Pad2)' }],
	['flash', 'failed', { 'U5.2': 'QSPI_SD2', 'U5.3': 'QSPI_SD1' }],
	['psram', 'failed', { 'U6.1': 'SD_DET' }],
	['charger', 'failed', { 'U2.4': 'VSYS' }],
	['charger', 'failed', { 'U2.1': 'unconnected-(U2-TS-Pad1)' }],
	['qwiic', 'unverified', { 'J4.3': 'GPIO7_SCL', 'J4.4': 'GPIO6_SDA' }],
	['rgbLed', 'failed', { 'D3.1': 'Net-(D3-DIN)', 'D3.3': 'unconnected-(D3-DIN-Pad3)' }]
] as const)('%s is %s after rewiring %o', (check, status, nets) => {
	const { board, refs } = rewired(nets);

	expect(checkCircuit(board, refs)[check].status).toBe(status);
});
