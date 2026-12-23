import { expect, test } from 'bun:test';
import { parseBoard } from './board.ts';
import { returnPaths } from './return-path.ts';

const fill = (layer: string, ...points: [number, number][]) =>
	`(zone (net "GND") (layers "${layer}") (filled_polygon (layer "${layer}") (pts ${points
		.map(([x, y]) => `(xy ${x} ${y})`)
		.join(' ')})))`;

const plane = (layer: string) => fill(layer, [0, -5], [20, -5], [20, 5], [0, 5]);

const track = (layer: string, from: number, to: number) =>
	`(segment (start ${from} 0) (end ${to} 0) (width 0.2) (layer "${layer}") (net "SIG"))`;

const via = (net: string, x: number, y: number) => `(via (at ${x} ${y}) (size 0.6) (net "${net}"))`;

const measure = (layers: string[], ...items: string[]) => {
	const stack = layers.map((layer, i) => `(${i} "${layer}" signal)`).join(' ');
	const board = parseBoard(`(kicad_pcb (layers ${stack}) ${items.join(' ')})`);

	return returnPaths(board, { bus: ['SIG'] }).bus[0]!;
};

const twoLayer = (...items: string[]) => measure(['F.Cu', 'B.Cu'], track('F.Cu', 1, 19), ...items);

test('a slot under a trace costs the detour around it, however little length it uncovers', () => {
	const slotted = twoLayer(
		fill('B.Cu', [0, -5], [20, -5], [20, 5], [10.25, 5], [10.25, -4], [9.75, -4], [9.75, 5], [0, 5])
	);

	expect(slotted.referencedMm / slotted.mm).toBeGreaterThan(0.95);
	expect(slotted.detour?.mm).toBeCloseTo(8, 0);
	expect(twoLayer(plane('B.Cu')).detour).toBeNull();
});

test('a split under a trace leaves its return current no path', () => {
	const split = twoLayer(
		fill('B.Cu', [0, -5], [9.75, -5], [9.75, 5], [0, 5]),
		fill('B.Cu', [10.25, -5], [20, -5], [20, 5], [10.25, 5])
	);

	expect(split.detour?.mm).toBe(Infinity);
});

test('a layer change between ground planes detours to the nearest ground via and back', () => {
	const layerChange = (...stitches: string[]) =>
		measure(
			['F.Cu', 'In1.Cu', 'In2.Cu', 'B.Cu'],
			plane('In1.Cu'),
			plane('In2.Cu'),
			track('F.Cu', 1, 10),
			via('SIG', 10, 0),
			track('B.Cu', 10, 19),
			...stitches
		).detour?.mm;

	expect(layerChange(via('GND', 10, 2))).toBeCloseTo(4, 0);
	expect(layerChange()).toBe(Infinity);
});
