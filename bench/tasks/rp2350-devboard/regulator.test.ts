import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseBoard, runDirectory, type Footprint } from '../../board.ts';
import type { CircuitRefs } from './circuit.ts';
import { regulator } from './regulator.ts';

function archived(run: string, file: string, rp2350: string, charger: string) {
	const path = `${runDirectory(`rp2350-devboard/${run}`)}/output/${file}`;
	const board = parseBoard(readFileSync(path, 'utf8'));

	const refs: CircuitRefs = {
		rp2350,
		charger,
		usbC: 'J1',
		flash: [],
		psram: [],
		qwiic: [],
		rgbLed: []
	};

	return (nets: Record<string, string> = {}, edits: Record<string, Partial<Footprint>> = {}) => {
		const footprints = board.footprints.map((part) => ({
			...part,
			...edits[part.ref],
			pads: part.pads.map((pad) => ({
				...pad,
				net: nets[`${part.ref}.${pad.number}`] ?? pad.net
			}))
		}));

		return regulator({ ...board, footprints }, refs);
	};
}

const lumen = archived('sprocket--gpt-6.3-astra', 'Lumen.kicad_pcb', 'U1', 'U40');
const kestrel = archived('sprocket--opus-5.6', 'kestrel.kicad_pcb', 'U4', 'U2');
const orbit = archived('backplane--gpt-6.3-astra', 'boards/Orbit/Orbit.kicad_pcb', 'U1', 'U5');

test('all six archived boards feed IOVDD from a nominal 3.3 V regulator', () => {
	for (const check of [
		lumen,
		kestrel,
		orbit,
		archived('claude-code--opus-5.6', 'kestrel2350.kicad_pcb', 'U4', 'U2'),
		archived('codex--gpt-6.3-astra', 'Kestrel.kicad_pcb', 'U1', 'U5'),
		archived('backplane--opus-5.6', 'boards/rp2350-devboard/rp2350-devboard.kicad_pcb', 'U1', 'U4')
	]) {
		const finding = check();
		expect(finding.status, finding.detail).toBe('passed');
		expect(finding.detail).toContain('3.3');
	}
});

test('startup needs independent input and enable, ground and bias', () => {
	expect(lumen({ 'U41.6': '/3V3' }).status).toBe('failed');
	expect(lumen({ 'U41.8': '/GND' }).status).toBe('failed');
	expect(kestrel({ 'U3.4': '' }).status).toBe('failed');
	expect(kestrel({ 'U3.7': '+3V3' }).status).toBe('failed');
	expect(kestrel({ 'R7.1': 'GND' }).status).toBe('failed');
	expect(orbit({}, { C4: { isPart: false } }).status).toBe('failed');
});

test('VIN and EN must each support both power sources', () => {
	expect(kestrel({ 'R7.1': 'VBUS' }).status).toBe('failed');
	expect(kestrel({ 'R7.1': 'VBAT' }).status).toBe('unverified');

	for (const pad of ['U6.2', 'U6.3']) {
		const usb = orbit({ [pad]: 'VBUS' });
		expect(usb.status).toBe('failed');
		expect(usb.detail).toContain('battery-only');
		const cell = orbit({ [pad]: 'VBAT' });
		expect(cell.status).toBe('failed');
		expect(cell.detail).toContain('USB-only');
	}
});

test('both switch pins need a fitted inductor between them', () => {
	expect(orbit({}, { L2: { isPart: false } }).status).toBe('failed');
	expect(kestrel({ 'U3.2': 'BB_LX1' }).status).toBe('failed');
	expect(lumen({ 'L40.1': '/SYS' }).status).toBe('failed');
});

test('sense and divider values determine output, not the rail name', () => {
	expect(lumen({ 'U41.10': '/SYS' }).status).toBe('failed');
	expect(orbit({}, { R6: { value: '900k' } }).detail).toContain('5.000 V');
	expect(orbit({}, { R6: { value: '900k' } }).status).toBe('failed');
	expect(kestrel({}, { R9: { value: '511k' } }).status).toBe('failed');
	expect(kestrel({}, { R8: { isPart: false } }).status).toBe('failed');
});

test('unknown pinouts, control signals and values stay unverified', () => {
	expect(orbit({}, { U6: { mpn: 'unknown' } }).status).toBe('unverified');
	expect(kestrel({ 'U3.5': 'CONTROL' }).status).toBe('unverified');
	expect(kestrel({}, { R8: { value: 'TBD' } }).status).toBe('unverified');
});
