import { expect, test } from 'bun:test';
import { parseBoard } from './board.ts';
import { emcChecks } from './emc.ts';

const pad = (number: string, net: string, x: number, y: number) =>
	`(pad "${number}" smd rect (at ${x} ${y}) (size 0.6 0.6) (layers "F.Cu") (net "${net}"))`;

const part = (ref: string, value: string, pads: string) =>
	`(footprint "test" (layer "F.Cu") (at 0 0) (property "Reference" "${ref}") (property "Value" "${value}") ${pads})`;

const track = (net: string, from: number, to: number, y: number) =>
	`(segment (start ${from} ${y}) (end ${to} ${y}) (width 0.25) (layer "F.Cu") (net "${net}"))`;

const fill = (net: string, left: number, right: number) =>
	`(zone (net "${net}") (layers "B.Cu") (filled_polygon (layer "B.Cu") (pts
		(xy ${left} -5) (xy ${right} -5) (xy ${right} 5) (xy ${left} 5))))`;

const port = part('J1', 'USB-C', pad('A5', 'CC', 0, -1) + pad('A6', 'D+', 0, 0));

function fixture(x = 8) {
	return parseBoard(`(kicad_pcb (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
		${port}
		${part('D1', 'TPD2E2U06', pad('1', 'D+', x, 0) + pad('2', 'GND', x, 1))}
		${track('D+', 0, x, 0)} ${track('GND', x, x + 1, 1)}
		(via (at ${x + 1} 1) (size 0.5) (net "GND")) ${fill('GND', -1, 20)}
		${part('U1', 'buck', pad('1', 'SW', 0, 7))}
		${part('L1', '1uH', pad('1', 'SW', 2, 7) + pad('2', '3V3', 4, 7))}
		${track('SW', 0, 2, 7)})`);
}

test('shared ten-point screens distinguish clean geometry from absent evidence', () => {
	const checks = emcChecks(fixture());
	expect(checks.reduce((sum, c) => sum + c.points, 0)).toBe(10);
	expect(checks.every((c) => c.status === 'passed' && c.share === 1)).toBe(true);
	const empty = emcChecks(parseBoard('(kicad_pcb)'));
	expect(empty.map((c) => c.label)).toEqual(checks.map((c) => c.label));
	expect(empty.every((c) => c.status === 'unverified' && c.share === 0)).toBe(true);
});

test('identified USB and switch nets without routing fail the layout checks', () => {
	const board = fixture();
	board.copper.tracks = [];
	const checks = emcChecks(board);
	expect(checks[0]).toMatchObject({ status: 'failed', share: 0 });
	expect(checks[3]).toMatchObject({ status: 'failed', share: 0 });
	expect(checks[3]!.detail).toContain('SW has no traces');
});

function unclampedPort(device: string) {
	const chip = part('U2', device, pad('1', 'D+', 8, 0));
	const board = parseBoard(`(kicad_pcb ${port} ${chip} ${track('D+', 0, 8, 0)})`);

	return emcChecks(board).slice(1, 3);
}

test('a USB bridge without an external clamp fails both ESD checks', () => {
	for (const check of unclampedPort('JMS583-QHFA3A')) {
		expect(check.status).toBe('failed');
		expect(check.share).toBe(0);
	}
});

test('an unidentified chip on a USB data line needs review for ESD protection', () => {
	for (const check of unclampedPort('Unknown IC')) {
		expect(check.status).toBe('unverified');
		expect(check.detail).toContain('U2');
	}
});

test('a narrow split across the return plane breaks an otherwise covered path', () => {
	const board = fixture();
	board.copper.zones = parseBoard(
		`(kicad_pcb ${fill('GND', -1, 3.8)} ${fill('GND', 4.2, 20)})`
	).copper.zones;
	expect(emcChecks(board)[0]!.status).toBe('failed');
});

test('an unfilled zone cannot verify a reference plane or a clamp via landing', () => {
	const board = fixture();
	board.copper.zones[0]!.fills = [];
	const checks = emcChecks(board);
	expect(checks[0]!.status).toBe('unverified');
	expect(checks[2]!.status).toBe('unverified');
});

test('a header with VBUS on pin 1 is not a USB-A data port', () => {
	const board = fixture();
	const header = part('J2', 'GPIO', pad('1', 'VBUS', 0, 7) + pad('2', 'GPIO', 1, 7));
	const extra = parseBoard(`(kicad_pcb ${header} ${track('GPIO', 1, 10, 7)})`);
	board.parts.push(...extra.parts);
	board.copper.tracks.push(...extra.copper.tracks);
	expect(emcChecks(board)[0]!.status).toBe('passed');
});

test('clamp must be close and connected, not just share a net label', () => {
	expect(emcChecks(fixture(14))[1]!.status).toBe('failed');
	const board = fixture();
	board.copper.tracks[0]!.end.x = 6;
	expect(emcChecks(board)[1]!.status).toBe('failed');
});

test('an adjacent ground via across an air gap gives no discharge path', () => {
	const board = fixture();
	board.copper.tracks = board.copper.tracks.filter((t) => t.net !== 'GND');
	expect(emcChecks(board)[2]!.status).toBe('failed');
});

test('a via connected to the clamp must land in the ground fill', () => {
	const board = fixture();
	board.copper.zones = parseBoard(`(kicad_pcb ${fill('GND', -1, 8.5)})`).copper.zones;
	expect(emcChecks(board)[2]!.status).toBe('failed');
});

test('a large switch pour counts even with a short inductor trace', () => {
	const board = fixture();
	board.copper.zones.push(...parseBoard(`(kicad_pcb ${fill('SW', 0, 10)})`).copper.zones);
	expect(emcChecks(board)[3]!.status).toBe('failed');
});
