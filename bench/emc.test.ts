import { expect, test } from 'bun:test';
import { parseBoard } from './board.ts';
import { emcChecks } from './emc.ts';

const pad = (number: string, net: string, x: number, y: number) =>
	`(pad "${number}" smd rect (at ${x} ${y}) (size 0.6 0.6) (layers "F.Cu") (net "${net}"))`;

const part = (ref: string, value: string, pads: string) =>
	`(footprint "test" (layer "F.Cu") (at 0 0) (property "Reference" "${ref}") (property "Value" "${value}") ${pads})`;

const track = (net: string, from: number, to: number, y: number) =>
	`(segment (start ${from} ${y}) (end ${to} ${y}) (width 0.25) (layer "F.Cu") (net "${net}"))`;

const via = (x: number) => `(via (at ${x} 1) (size 0.5) (net "GND"))`;

const fill = `(zone (net "GND") (layers "B.Cu") (filled_polygon (layer "B.Cu") (pts
	(xy -5 -5) (xy 20 -5) (xy 20 5) (xy -5 5))))`;

const port = part(
	'J1',
	'USB-C',
	pad('A5', 'CC', 0, -1) + pad('A6', 'D+', 0, 0) + pad('A1', 'GND', 0, 1)
);

const board = (items: string) =>
	parseBoard(`(kicad_pcb (layers (0 "F.Cu" signal) (31 "B.Cu" signal)) ${items})`);

const portGround = track('GND', 0, 1, 1) + via(1);

function clampBoard({ x = 8, signalEnd = 8, groundVia = via(9), plane = fill } = {}) {
	return board(`${port} ${portGround} ${plane}
		${part('D1', 'TPD2E2U06', pad('1', 'D+', x, 0) + pad('2', 'GND', x, 1))}
		${track('D+', 0, signalEnd, 0)} ${track('GND', x, x + 1, 1)} ${groundVia}`);
}

test('five shared points for local connector and clamp copper', () => {
	const checks = emcChecks(clampBoard());
	expect(checks.reduce((sum, check) => sum + check.points, 0)).toBe(5);

	for (const check of checks) expect(check).toMatchObject({ status: 'passed', share: 1 });
});

test('missing devices or unfilled planes give no evidence', () => {
	const unfilled = clampBoard({ plane: '(zone (net "GND") (layers "B.Cu"))' });

	for (const b of [
		board(''),
		unfilled,
		board(port + part('U1', 'USB bridge', pad('1', 'D+', 1, 0)))
	])
		for (const check of emcChecks(b))
			expect(check).toMatchObject({ status: 'unverified', share: 0 });
});

test('each connector ground needs local access, excluding the shell and unrelated headers', () => {
	const usb = part(
		'J2',
		'USB-A',
		pad('4', 'GND', 0, 1) + pad('7', 'GND', 8, 1) + pad('SH', 'GND', 9, 1)
	);

	const header = part('J3', 'GPIO', pad('A5', 'GPIO', 0, 3) + pad('A1', 'GND', 5, 1));
	const b = board(usb + header + fill + portGround + via(9));
	expect(emcChecks(b)[0]).toMatchObject({
		status: 'failed',
		share: 0.5,
		detail: expect.stringContaining('J2.7')
	});
});

test('a direct pour and a plated port pin can reach fill without a separate via', () => {
	for (const b of [
		board(port + fill.replaceAll('B.Cu', 'F.Cu')),
		board(port.replaceAll('smd', 'thru_hole').replaceAll('F.Cu', '*.Cu') + fill)
	])
		expect(emcChecks(b)[0]?.status).toBe('passed');
});

test('a nearby via cannot bridge a gap or reach a pour on the wrong net', () => {
	const gap = board(port + track('GND', 0, 0.6, 1) + via(1) + fill);
	expect(emcChecks(gap)[0]?.status).toBe('failed');
	const wrong = board(port + portGround + fill.replace('GND', 'AGND'));
	expect(emcChecks(wrong)[0]?.status).toBe('unverified');
});

test('a distant via on a connected ground trace is not local', () => {
	expect(emcChecks(board(port + track('GND', 0, 5, 1) + via(5) + fill))[0]?.status).toBe('failed');
});

test('clamp layout requires proximity, connected signal copper and a local ground bond', () => {
	for (const b of [
		clampBoard({ signalEnd: 6 }),
		clampBoard({ groundVia: '' }),
		clampBoard({ x: 14, signalEnd: 14, groundVia: via(15) })
	]) {
		const [connector, clamp] = emcChecks(b);
		expect(connector?.status).toBe('passed');
		expect(clamp).toMatchObject({ status: 'failed', share: 0 });
	}
});
