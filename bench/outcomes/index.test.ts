import { expect, test } from 'bun:test';
import { decodeUnsuccessful, reliability, type Attempt } from './index.ts';

const first: Attempt = {
	task: 'rp2350-devboard',
	harness: 'backplane',
	model: 'opus-5.5',
	machine: 'linux',
	effort: 'medium',
	attempt: 1,
	outcome: 'pass',
	costUsd: 5,
	minutes: 20
};

test('counts only recorded attempts and includes failed spending in cost per pass', () => {
	const { groups, totals } = reliability([
		first,
		{ ...first, attempt: 3, outcome: 'blocked', minutes: 40 },
		{ ...first, attempt: 4, outcome: 'timeout', minutes: 90 },
		{ ...first, attempt: 5 },
		{ ...first, effort: 'high', outcome: 'unknown' },
		{ ...first, harness: 'sprocket', outcome: 'crash' }
	]);

	expect(groups).toHaveLength(3);
	expect(groups[0].medianMinutes).toBe(30);
	expect(groups[0]).toMatchObject({ attempts: 4, submissions: 3, pass: 2, costPerPassUsd: 10 });
	expect(groups[1]).toMatchObject({ unknown: 1, costPerPassUsd: null });
	expect(totals).toMatchObject({
		attempts: 6,
		timeout: 1,
		crash: 1,
		blocked: 1,
		costPerPassUsd: 15
	});
});

test('a missing cost makes cost per pass unknown without hiding known spend', () => {
	const records = decodeUnsuccessful([
		{ ...first, attempt: 2, outcome: 'incomplete', costUsd: null },
		{ ...first, attempt: 3, outcome: 'crash', costUsd: 0 }
	]);

	const { totals } = reliability([first, ...records]);

	expect(totals).toMatchObject({
		attempts: 3,
		submissions: 1,
		incomplete: 1,
		unknownCosts: 1,
		knownCostUsd: 5,
		costPerPassUsd: null
	});
});

test('the unsuccessful ledger cannot add a screen result or duplicate a published run', () => {
	const crash = { ...first, outcome: 'crash' };

	expect(() => decodeUnsuccessful([first])).toThrow();
	expect(() => decodeUnsuccessful([{ ...crash, costUsd: -1 }])).toThrow();
	expect(() => reliability([first, ...decodeUnsuccessful([crash])])).toThrow('Duplicate run id');
});
