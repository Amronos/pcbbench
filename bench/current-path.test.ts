import { expect, test } from 'bun:test';
import { powerPath } from './audit.ts';
import { parseBoard } from './board.ts';

const pad = (ref: string, x: number) =>
	`(footprint "${ref}" (layer "F.Cu") (at ${x} 0) (property "Reference" "${ref}")
		(pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net "VBAT")))`;

const track = (from: number, to: number, width: number) =>
	`(segment (start ${from} 0) (end ${to} 0) (width ${width}) (layer "F.Cu") (net "VBAT"))`;

const riseC = (...tracks: string[]) => {
	const board = parseBoard(`(kicad_pcb ${pad('U1', 0)} ${pad('J1', 20)} ${tracks.join(' ')})`);
	const [from, to] = board.footprints;

	return powerPath(board, 1.5, from!.pads, to)?.riseC;
};

test('a thin trace is as hot in short pieces as in one', () => {
	const pieces = Array.from({ length: 40 }, (_, i) => track(i / 2, (i + 1) / 2, 0.2));
	const whole = riseC(track(0, 20, 0.2));

	expect(whole).toBeGreaterThan(0);
	expect(riseC(...pieces)).toBe(whole);
});

test('a short neck between wide traces adds no heat', () => {
	const wide = riseC(track(0, 20, 2));

	expect(wide).toBeGreaterThan(0);
	expect(riseC(track(0, 9.7, 2), track(9.7, 10.3, 0.2), track(10.3, 20, 2))).toBe(wide);
});

test('a wide trace connects to a via beside its end', () => {
	const via = `(via (at 10 0) (size 0.5) (drill 0.2) (layers "F.Cu" "B.Cu") (net "VBAT"))`;

	expect(riseC(track(0, 9.6, 1.2), via, track(10.4, 20, 1.2))).toBeGreaterThan(0);
});
