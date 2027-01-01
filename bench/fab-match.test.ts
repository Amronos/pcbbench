import { expect, test } from 'bun:test';
import { layerDifference } from './fab-match.ts';

test('one missing 0.15 mm via in the Rill drill file fails the comparison', () => {
	expect(layerDifference('PTH', 26, 58868).differs).toBe(true);
});

test.each(['PTH', 'NPTH'])('%s checks unmatched pixels before percentage rounding', (layer) => {
	const difference = layerDifference(layer, 1, 100000);
	expect(difference.differs).toBe(true);
	expect(difference.percent).toBeGreaterThan(0);
	expect(layerDifference(layer, 0, 100000).differs).toBe(false);
	expect(layerDifference(layer, 0, 0)).toEqual({ percent: 0, differs: false });
});

test('artwork keeps its existing percentage allowance', () => {
	expect(layerDifference('F.Cu', 26, 58868)).toEqual({ percent: 0.04, differs: false });
	expect(layerDifference('F.Cu', 11, 10000).differs).toBe(true);
});
