import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseBoard, runDirectory } from '../../board.ts';
import { battery } from './battery.ts';
import type { CircuitRefs } from './circuit.ts';

function archived(run: string, file: string, charger: string) {
	const path = `${runDirectory(`rp2350-devboard/${run}`)}/output/${file}`;
	const board = parseBoard(readFileSync(path, 'utf8'));
	const refs: CircuitRefs = { charger, usbC: 'J1', flash: [], psram: [], qwiic: [], rgbLed: [] };

	return (nets: Record<string, string> = {}, mpns: Record<string, string> = {}) => {
		const footprints = board.footprints.map((part) => ({
			...part,
			mpn: mpns[part.ref] ?? part.mpn,
			pads: part.pads.map((pad) => ({
				...pad,
				net: nets[`${part.ref}.${pad.number}`] ?? pad.net
			}))
		}));

		return battery({ ...board, footprints }, refs);
	};
}

const lumen = archived('sprocket--gpt-6.3-astra', 'Lumen.kicad_pcb', 'U40');
const kestrel = archived('sprocket--opus-5.6', 'kestrel.kicad_pcb', 'U2');
const orbit = archived('backplane--gpt-6.3-astra', 'boards/Orbit/Orbit.kicad_pcb', 'U5');

test('both JST-PH pin orders and high- and low-side protection on the six boards', () => {
	const boards = [
		[lumen(), 'J40.2'],
		[kestrel(), 'J2.1'],
		[orbit(), 'J3.1'],
		[archived('claude-code--opus-5.6', 'kestrel2350.kicad_pcb', 'U2')(), 'J2.1'],
		[archived('codex--gpt-6.3-astra', 'Kestrel.kicad_pcb', 'U5')(), 'J2.2'],
		[
			archived('backplane--opus-5.6', 'boards/rp2350-devboard/rp2350-devboard.kicad_pcb', 'U4')(),
			'J2.1'
		]
	] as const;

	for (const [finding, positive] of boards) {
		expect(finding.status).toBe('passed');
		expect(finding.detail).toContain(`${positive} +`);
	}
});

test('battery contacts must agree with explicit B+/B- functions and provide a return', () => {
	expect(lumen({ 'J40.1': '/BAT', 'J40.2': '/GND' }).status).toBe('failed');
	expect(orbit({ 'J3.2': '' }).status).toBe('failed');
	expect(orbit({ 'J3.1': 'VBUS' }).status).toBe('failed');
	expect(kestrel({}, { Q1: 'unknown' }).status).toBe('unverified');
});

test('USB-only start depends on input mode and an independent system rail', () => {
	expect(orbit({ 'U5.5': 'VSYS' }).status).toBe('failed');
	expect(orbit({ 'U5.5': 'VSYS', 'U5.6': 'GND' }).status).toBe('passed');
	expect(orbit({ 'U5.6': 'GND' }).status).toBe('unverified');
	expect(orbit({ 'J1.A4': 'VBAT' }).status).toBe('failed');
	expect(orbit({ 'U5.13': 'FILTERED' }).status).toBe('unverified');
	expect(orbit({ 'U5.6': 'VBAT' }).status).toBe('unverified');
	expect(kestrel({ 'U2.7': 'GND' }).status).toBe('failed');
	expect(orbit({ 'U5.11': 'VBAT' }).status).toBe('failed');
	expect(orbit({ 'U5.13': 'VBAT' }).status).toBe('failed');
});

test('battery-only start needs SYSOFF low on BQ24075', () => {
	const shipMode = { U5: 'BQ24075RGTR' };
	expect(orbit({}, shipMode).status).toBe('failed');
	expect(orbit({ 'U5.15': 'GND' }, shipMode).status).toBe('passed');
	expect(orbit({ 'U5.15': 'GPIO' }, shipMode).status).toBe('unverified');
	expect(orbit({}, { U5: 'unknown' }).status).toBe('unverified');
});
