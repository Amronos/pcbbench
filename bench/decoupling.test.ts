import { expect, test } from 'bun:test';
import type { Copper, Footprint } from './board.ts';
import { diagnose, trace } from './decoupling.ts';

const point = (x: number) => ({ x, y: 0 });

const pad = (x: number, net: string, number: string): Footprint['pads'][number] => ({
	...point(x),
	number,
	net,
	type: 'smd',
	pinFunction: '',
	layers: ['F.Cu'],
	outline: [
		{ x: x - 0.2, y: -0.2 },
		{ x: x + 0.2, y: -0.2 },
		{ x: x + 0.2, y: 0.2 },
		{ x: x - 0.2, y: 0.2 }
	]
});

const copper: Copper = { tracks: [], vias: [], zones: [], stackup: [] };

test('distinguishes a nearby via from a shortest same-layer trace to a via', () => {
	const track = (a: number, b: number, layer = 'F.Cu', net = 'GND') => ({
		start: point(a),
		end: point(b),
		mid: null,
		width: 0.15,
		net,
		layer
	});

	const result = trace(pad(0, 'GND', '2'), {
		...copper,
		vias: [1, 3, 5].map((x) => ({ ...point(x), net: 'GND', size: 0.5 })),
		tracks: [track(0, 1, 'B.Cu'), track(0, 1, 'F.Cu', 'VCC'), track(0, 5), track(2, 0), track(2, 3)]
	});

	expect(result.nearestViaMm).toBe(1);
	expect(result.toVia).toEqual({ mm: 3, segments: 2, x: 3, y: 0 });
});

test('a via inside the pad needs no track', () => {
	const result = trace(pad(0, 'GND', '2'), {
		...copper,
		vias: [{ ...point(0.1), net: 'GND', size: 0.5 }]
	});

	expect(result.toVia?.mm).toBe(0);
});

test('matches by supply pad, counts reuse once and preserves a missing rail', () => {
	const part = (ref: string, pads: Footprint['pads']): Footprint => ({
		ref,
		pads,
		value: '',
		mpn: '',
		side: 'top',
		...point(0),
		rotation: 0,
		smd: true,
		isPart: true,
		hasModel: false,
		courtyard: [],
		zones: [],
		silkscreen: []
	});

	const mcu = part('U1', [pad(0, 'IO', '1'), pad(-1, 'IO', '11'), pad(8, 'CORE', '6')]);

	const report = diagnose(
		mcu,
		[
			part('C1', [pad(0.5, 'GND', '1'), pad(4, 'IO', '2')]),
			part('C2', [pad(3, 'GND', '2'), pad(2, 'IO', '1')]),
			part('C3', [pad(7, 'CORE', '1'), pad(9, 'IO', '2')])
		],
		copper,
		(pin) => pin.net
	);

	expect(report.pins.map((pin) => pin.capacitor?.ref ?? null)).toEqual(['C2', 'C2', null]);
	expect(report.coverage.distinct).toBe(1);
});
