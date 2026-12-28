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

const backplane = archived(
	'backplane--opus-5.6',
	'boards/rp2350-devboard/rp2350-devboard.kicad_pcb',
	{
		rp2350: 'U1',
		usbC: 'J1',
		charger: 'U4',
		flash: ['U2'],
		psram: ['U3'],
		qwiic: ['J4'],
		rgbLed: ['D1']
	}
);

const statuses = ({ board, refs }: { board: Board; refs: CircuitRefs }) =>
	Object.values(checkCircuit(board, refs)).map((finding) => finding.status);

const externalCore = archived('codex--gpt-6.3-astra', 'Kestrel.kicad_pcb', {
	rp2350: 'U1',
	flash: [],
	psram: [],
	qwiic: [],
	rgbLed: []
});

// A board with pads, keyed by reference and pad number, moved to other nets.
const rewired = (nets: Record<string, string>, source = backplane) => ({
	...source,
	board: {
		...source.board,
		footprints: source.board.footprints.map((footprint) => ({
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

test.each([
	['passed', {}],
	['failed', { 'U1.50': 'CORE' }],
	['unverified', { 'U4.4': 'BAT' }]
] as const)('an external core supply is %s after rewiring %o', (status, nets) => {
	const { board, refs } = rewired(nets, externalCore);

	expect(checkCircuit(board, refs).coreRegulator.status).toBe(status);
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
		{ 'J1.A6': '/USBC_D-', 'J1.B6': '/USBC_D-', 'J1.A7': '/USBC_D+', 'J1.B7': '/USBC_D+' }
	],
	['usbData', 'failed', { 'J1.B6': 'unconnected-(J1-D+-PadB6)' }],
	['usbCc', 'failed', { 'J1.B5': '/CC1' }],
	['usbCc', 'unverified', { 'U7.2': '/CC1' }],
	['supplies', 'failed', { 'U1.10': '+3V3' }],
	['supplies', 'unverified', { 'U1.32': '+1V1_B', 'C23.1': '+1V1_B' }],
	['coreRegulator', 'unverified', { 'L1.2': 'unconnected-(L1-Pad2)' }],
	['flash', 'failed', { 'U2.2': 'QSPI_SD2', 'U2.3': 'QSPI_SD1' }],
	['psram', 'failed', { 'U3.1': 'SD_DET' }],
	['charger', 'failed', { 'U4.4': 'VSYS' }],
	['charger', 'failed', { 'U4.1': 'unconnected-(U4-TS-Pad1)' }],
	['qwiic', 'unverified', { 'J4.3': 'GP5_SCL', 'J4.4': 'GP4_SDA' }],
	['rgbLed', 'failed', { 'D1.1': 'RGB_DIN', 'D1.3': 'unconnected-(D1-DIN-Pad3)' }]
] as const)('%s is %s after rewiring %o', (check, status, nets) => {
	const { board, refs } = rewired(nets);

	expect(checkCircuit(board, refs)[check].status).toBe(status);
});
