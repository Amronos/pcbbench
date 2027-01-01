import { expect, test } from 'bun:test';
import { hostBudget } from './review.ts';

const supply = { hostAmps: 3, buckAmps: 3, bridgeIO: 'buck' } as const;

test('5 V availability estimates are separate from 4.5 V drive limits', () => {
	const budget = hostBudget({
		...supply,
		bridgeIO: 'LDO',
		hostAmps: 0.9,
		estimates: [
			{ amps: 0.9, watts: 3.3 },
			{ amps: 1.5, watts: 6 }
		]
	});

	expect(budget.fits).toBe(true);
	expect(budget.detail).toContain('3.26–3.46 W');
	expect(budget.detail).toContain('5.81–6.16 W');
	expect(budget.detail).toContain('Derate to 4.74 W');
});

test('a declared SSD load must fit both the input path and the shared converter', () => {
	const load = { ...supply, ssdWatts: 9 };
	expect(hostBudget(load).fits).toBe(true);
	expect(hostBudget({ ...load, inputLimit: 2.6 }).fits).toBe(false);
	expect(hostBudget({ ...load, hostAmps: 1.5 }).fits).toBe(false);
	expect(hostBudget({ ...load, ssdWatts: 9.9 }).fits).toBe(false);
	expect(hostBudget({ ...load, ssdWatts: 9.9, buckAmps: 4 }).fits).toBe(true);
});

test('conversion losses and the bridge reduce the available drive power', () => {
	const weak = { ...supply, hostAmps: 0.9, bridgeIO: 'LDO' } as const;
	expect(hostBudget(weak).detail).toContain('Derived peak limit: 2.4 W');
	expect(hostBudget({ ...weak, ssdWatts: 2.5 }).fits).toBe(false);
	expect(hostBudget({ ...weak, hostAmps: 0.15 }).fits).toBe(false);
});
