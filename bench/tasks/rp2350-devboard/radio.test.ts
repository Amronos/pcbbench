import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseBoard, runDirectory } from '../../board.ts';
import { radioAccess } from './radio.ts';

function archived(run: string, file: string) {
	const path = `${runDirectory(`rp2350-devboard/${run}`)}/output/${file}.kicad_pcb`;
	const board = parseBoard(readFileSync(path, 'utf8'));

	return (nets: Record<string, string> = {}, omit = '') => {
		const footprints = board.footprints
			.filter((part) => part.ref !== omit)
			.map((part) => ({
				...part,
				pads: part.pads.map((pad) => ({
					...pad,
					net: nets[`${part.ref}.${pad.number}`] ?? pad.net
				}))
			}));

		return radioAccess({ ...board, footprints });
	};
}

const lumen = archived('sprocket--gpt-6.3-astra', 'Lumen');
const kestrel = archived('codex--gpt-6.3-astra', 'Kestrel');
const rm2 = archived('sprocket--opus-5.6', 'kestrel');

test('C3 ROM access through RP2350 GPIOs or bare programming pads', () => {
	const orbit = archived('backplane--gpt-6.3-astra', 'boards/Orbit/Orbit');

	for (const check of [orbit, lumen, kestrel]) {
		const result = check();
		expect(result.status, result.detail).toBe('passed');
	}

	expect(lumen().detail).toContain('EN: GPIO20');
	expect(kestrel().detail).toContain('GPIO9: J7.4');
	expect(kestrel({ 'U1.7': '', 'U1.8': '' }).status).toBe('passed');
});

test('a working UART alone cannot select ROM download mode', () => {
	expect(kestrel({}, 'J7').status).toBe('failed');
	expect(lumen({}, 'R71').status).toBe('failed');
	expect(lumen({ 'U70.7': '/GND' }).status).toBe('failed');
	expect(lumen({}, 'R72').status).toBe('unverified');
	expect(lumen({ 'U70.8': '/ESP_EN' }).status).toBe('failed');
	expect(lumen({ 'U70.12': '/RADIO_RX' }).status).toBe('failed');
});

test('all three RM2 designs isolate nIRQ from shared GPIO24 with 10 kΩ', () => {
	for (const check of [
		rm2,
		archived('backplane--opus-5.6', 'boards/rp2350-devboard/rp2350-devboard'),
		archived('claude-code--opus-5.6', 'kestrel2350')
	]) {
		const result = check();
		expect(result.status, result.detail).toBe('passed');
		expect(result.detail).toContain('GPIO24');
	}
});

test('RM2 also accepts a dedicated interrupt, but not an open or short to DI', () => {
	expect(rm2({ 'U4.25': 'WAKE', 'U7.10': 'WAKE' }, 'R31').status).toBe('passed');
	expect(rm2({}, 'R31').status).toBe('failed');
	expect(rm2({ 'U7.10': 'WL_DATA' }).status).toBe('failed');
});
