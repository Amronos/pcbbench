import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { Lcsc } from './lcsc.ts';
import { lifecycle, priceLine } from './price.ts';

test('distinguishes discontinued parts from missing or unfamiliar lifecycle data', () => {
	expect(lifecycle('stop_product')).toBe('discontinued');
	expect(lifecycle(null)).toBe('unknown');
	expect(lifecycle('unrecognized')).toBe('unknown');
});

test('a mismatched distributor code falls back to the active MPN and its quantity prices', async () => {
	const line = { refs: 'U1', qty: 1, mpn: 'ABC', lcsc: 'C1' };

	const product = {
		productCode: 'C2',
		productModel: 'ABC',
		productCycle: 'normal',
		minBuyNumber: 2,
		productPriceList: [
			{ ladder: 1, usdPrice: 1 },
			{ ladder: 5, usdPrice: 0.8 }
		]
	};

	const result = await Effect.runPromise(
		priceLine(line, undefined).pipe(
			Effect.provideService(Lcsc, {
				productByCode: () => Effect.succeed({ ...product, productCode: 'C1', productModel: 'DEF' }),
				exactMatches: () =>
					Effect.succeed([{ ...product, productCode: 'C3', productCycle: 'stop_product' }, product])
			})
		)
	);

	expect(result).toMatchObject({
		source: 'LCSC C2',
		lifecycle: 'active',
		oneBoard: { usd: 2 },
		fiveBoards: { usd: 4 }
	});
});
