import { expect, test } from 'bun:test';
import { Schema } from 'effect';
import hubFixture from './fixtures/pd-hub.json';
import adapterFixture from './fixtures/usb-nvme.json';
import { Measurements, verify } from './verify.ts';

const decode = Schema.decodeUnknownSync(Measurements);
const hub = decode(hubFixture);
const adapter = decode(adapterFixture);
const [first, ...rest] = adapter.pairs;

test('accepts complete routes and simultaneous loads, including equality at limits', () => {
	expect(verify('usb-nvme', adapter)).toEqual({ pass: true, issues: [] });
	expect(verify('pd-hub', hub)).toEqual({ pass: true, issues: [] });
	expect(verify('pd-hub', adapter).pass).toBe(false);
});

test('checks polarity at every connector and requires each path exactly once', () => {
	for (const [task, report] of [
		['usb-nvme', adapter],
		['pd-hub', hub]
	] as const) {
		for (const pair of report.pairs) {
			const others = report.pairs.filter((other) => other !== pair);
			const swapped = { ...pair, p: pair.n, n: pair.p };

			expect(verify(task, { ...report, pairs: [...others, swapped] }).pass).toBe(false);
			expect(verify(task, { ...report, pairs: [...others, others[0]] }).issues).toContain(
				`${pair.path}: missing path`
			);
		}
	}
});

test('includes vertical travel in skew but excludes it from planar coverage', () => {
	const changed = (p: typeof first.p) =>
		verify('usb-nvme', { ...adapter, pairs: [{ ...first, p }, ...rest] }).issues;

	expect(changed(['A2', 15000, 11999, [1399]])).toEqual([
		'host.tx1.A2: paired 11999/15000 µm',
		'host.tx1: skew 251 µm exceeds 250 µm'
	]);
	expect(changed(['A2', 15000, 15001, [1400]])).toHaveLength(1);
	expect(changed(['A2', 15000, 12000, [700, 700]])).toEqual(['host.tx1: via counts 2/1']);
});

test('rejects a matched five-via route and excessive USB 2 skew', () => {
	const pairs = [...adapter.pairs];
	const vias = [100, 100, 100, 100, 100];

	pairs[0] = { ...first, p: ['A2', 15000, 12000, vias], n: ['A3', 15000, 12000, vias] };
	pairs[4] = { ...pairs[4], n: ['A7', 18001, 15000, []] };

	expect(verify('usb-nvme', { ...adapter, pairs }).issues).toEqual([
		'host.tx1: via counts 5/5',
		'host.usb2a: skew 1001 µm exceeds 1000 µm'
	]);
});

test('a correct aggregate current cannot hide an untested or undervoltage port', () => {
	const [a, b] = hub.loads;

	const loads = [
		{ ...a, mA: 1000 },
		{ ...b, mA: 800, min_mV: 4749 }
	];

	expect(verify('pd-hub', { ...hub, loads }).issues).toHaveLength(3);
	expect(verify('pd-hub', { ...hub, loads: [a, a] }).issues).toEqual([
		'cam1: unexpected or duplicate load',
		'cam2: missing load'
	]);
	expect(verify('usb-nvme', { ...adapter, peakInput_mA: 3001 }).pass).toBe(false);
});

test('requires finite positive length and explicit via measurements', () => {
	for (const p of [
		['A2', 0, 0, []],
		['A2', 200, 180],
		['A2', 200, 180, [Infinity]]
	]) {
		expect(() => decode({ ...adapter, pairs: [{ ...first, p }, ...rest] })).toThrow();
	}
});
