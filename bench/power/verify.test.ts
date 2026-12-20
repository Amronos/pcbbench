import { expect, test } from 'bun:test';
import { Schema } from 'effect';
import clean from './fixtures/clean.json';
import fault from './fixtures/fault.json';
import loads from './fixtures/loads.json';
import { Report, Requirements, verifyPower } from './verify.ts';

const requirements = Schema.decodeUnknownSync(Requirements)(loads);
const decode = Schema.decodeUnknownSync(Report);
const report = decode(clean);
const [net] = report.nets;
const [load] = net.loads;
const [via] = net.vias;

test('accepts the clean KRT solve', () => {
	expect(verifyPower(requirements, report)).toEqual({ pass: true, issues: [] });
});

test('reports both failures in a complete exit-0 solve', () => {
	expect(verifyPower(requirements, decode(fault))).toEqual({
		pass: false,
		issues: ['+3V3: U1.1: 19.0127 mV exceeds 12 mV', '+3V3: via (20, 10): 1 A over 0.3887 A rating']
	});
});

test('requires each specified pad and current even when totals match', () => {
	const split = { ...load, current_a: 0.5 };

	const result = verifyPower(requirements, {
		...report,
		nets: [{ ...net, loads: [split, split] }]
	});

	expect(result.issues).toContain('+3V3: U1.1: expected 1 A, got 0.5 A');
	expect(result.issues).toContain('+3V3: U1.1: unexpected or duplicate load');
});

test('rejects missing, partial and contradictory solves', () => {
	for (const change of [
		{ nets: [] },
		{ nets: [net, net] },
		{ complete: false },
		{ unknown_nets: ['VCC'] },
		{ nets: [{ ...net, loads: [{ ...load, pad: 'U2.1' }] }] },
		{ nets: [{ ...net, loads: [{ ...load, unreached: true }] }] },
		{ nets: [{ ...net, complete: false }] },
		{ nets: [{ ...net, total_current_a: 0 }] },
		{ nets: [{ ...net, errors: ['no source pad'] }] }
	]) {
		expect(verifyPower(requirements, { ...report, ...change }).pass).toBe(false);
	}
});

test('checks each rail independently and allows equality at its limit', () => {
	const other = { ...net, net: 'VCC' };
	const both = { ...report, nets: [other, net] };

	const limits = (max_drop_mv: number) => ({
		nets: { ...requirements.nets, VCC: { ...requirements.nets['+3V3'], max_drop_mv } }
	});

	expect(verifyPower(limits(10.6531), both).pass).toBe(true);
	expect(verifyPower(limits(10), both).issues).toEqual(['VCC: U1.1: 10.6531 mV exceeds 10 mV']);
});

test('checks both the via flag and reported currents independently', () => {
	for (const change of [{ over: true }, { rating_a: 0.5 }]) {
		const overloaded = { ...net, vias: [{ ...via, ...change }] };

		expect(verifyPower(requirements, { ...report, nets: [overloaded] }).pass).toBe(false);
	}
});

test('rejects empty requirements and missing via evidence at decode time', () => {
	expect(() => Schema.decodeUnknownSync(Requirements)({ nets: {} })).toThrow();
	expect(() => decode({ ...report, nets: [{ ...net, vias: undefined }] })).toThrow();
});
