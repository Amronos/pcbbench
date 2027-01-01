import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, DateTime, Effect, FileSystem, Layer, Schema } from 'effect';
import { Command } from 'effect/cli';
import { readRunInfo, runDirectory, updateMetrics } from './board.ts';
import { isSamePart, readBom } from './bom.ts';
import { Lcsc, type LcscProduct } from './lcsc.ts';
import { BATCH_BOARDS, hasOrderFiles, RunFiles, runIdArgument } from './runs.ts';

const Tier = Schema.Struct({ ladder: Schema.Number, usd: Schema.Number });

type Tier = typeof Tier.Type;

export const Fix = Schema.Struct({
	area: Schema.Literals(['bom', 'pcb', 'fabSpec']),
	problem: Schema.String,
	fix: Schema.String,
	refs: Schema.optional(Schema.String),
	mpn: Schema.optional(Schema.String)
});

export type Fix = typeof Fix.Type;

const overrideFields = {
	buyMpn: Schema.optional(Schema.String),
	fixes: Schema.optional(Schema.Array(Fix))
};

const PriceOverride = Schema.Union([
	Schema.Struct({ ...overrideFields, lcsc: Schema.String }),
	Schema.Struct({
		...overrideFields,
		source: Schema.String,
		minBuy: Schema.Number,
		tiers: Schema.Array(Tier)
	})
]);

type PriceOverride = typeof PriceOverride.Type;

const PriceOverrides = Schema.fromJsonString(Schema.Record(Schema.String, PriceOverride));

const Quote = Schema.Struct({ pcbUsd: Schema.Number, assemblyUsd: Schema.Number });

type Quote = typeof Quote.Type;

const PcbwayQuote = Schema.fromJsonString(
	Schema.Struct({
		one: Schema.Struct({ ...Quote.fields, pcbQty: Schema.Number }),
		five: Quote,
		options: Schema.Struct({ size_mm: Schema.String }),
		fixes: Schema.optional(Schema.Array(Fix))
	})
);

type Line = { refs: string; qty: number; mpn: string; lcsc: string | null };

type Part = {
	lifecycle: 'active' | 'discontinued' | 'unknown';
	source: string;
	buyMpn: string;
	minBuy: number;
	tiers: ReadonlyArray<Tier>;
	fixes?: ReadonlyArray<Fix>;
};

class MissingPriceError extends Schema.TaggedError<MissingPriceError>()('MissingPriceError', {
	message: Schema.String
}) {}

const round = (usd: number) => Math.round(usd * 100) / 100;

const normalize = (mpn: string) => mpn.replaceAll(/[\s-]/g, '').toLowerCase();

export function lifecycle(cycle: LcscProduct['productCycle']): Part['lifecycle'] {
	if (cycle === 'normal') return 'active';

	if (cycle === 'stop_product' || cycle === 'obsolete' || cycle === 'discontinued')
		return 'discontinued';

	return 'unknown';
}

const toPart = (product: LcscProduct | null): Part | null =>
	product?.productPriceList?.length
		? {
				lifecycle: lifecycle(product.productCycle),
				source: `LCSC ${product.productCode}`,
				buyMpn: product.productModel,
				minBuy: product.minBuyNumber,
				tiers: product.productPriceList.map((tier) => ({ ladder: tier.ladder, usd: tier.usdPrice }))
			}
		: null;

const partByCode = (code: string) =>
	Lcsc.use((lcsc) => lcsc.productByCode(code)).pipe(Effect.map(toPart));

const partByMpn = Effect.fnUntraced(function* (mpn: string) {
	const lcsc = yield* Lcsc;

	for (const keyword of new Set([mpn, mpn.replaceAll('-', '')])) {
		const matches = yield* lcsc.exactMatches(keyword);

		const candidates = matches.filter(
			(p) => isSamePart(mpn, p.productModel) && p.productPriceList?.length
		);

		const best = candidates.find((p) => lifecycle(p.productCycle) === 'active') ?? candidates[0];

		if (best) return toPart(best);
	}

	return null;
});

const lookUpPart = Effect.fnUntraced(function* (line: Line, override: PriceOverride | undefined) {
	const mpn = override?.buyMpn ?? line.mpn;
	const code = override && 'lcsc' in override ? override.lcsc : line.lcsc;

	if (code) {
		const part = yield* partByCode(code);

		if (part && isSamePart(mpn, part.buyMpn)) return part;
	}

	const current = yield* partByMpn(mpn);

	if (current || !override || 'lcsc' in override) return current;

	return { buyMpn: line.mpn, ...override, lifecycle: 'unknown' } satisfies Part;
});

const findPart = Effect.fn('findPart')(function* (line: Line, override: PriceOverride | undefined) {
	const part = yield* lookUpPart(line, override);

	if (!part?.tiers.length || part.tiers.some((tier) => tier.usd <= 0))
		return yield* new MissingPriceError({
			message: `No price for ${line.mpn} (${line.refs}); add it to part-prices.json`
		});

	return { ...part, fixes: override?.fixes };
});

function cost({ minBuy, tiers }: Pick<Part, 'minBuy' | 'tiers'>, needed: number) {
	const buy = Math.max(needed, minBuy);
	const unitUsd = tiers.filter((tier) => tier.ladder <= buy).at(-1)?.usd ?? tiers[0]!.usd;

	return { buy, unitUsd, usd: round(buy * unitUsd) };
}

export const priceLine = Effect.fn('priceLine')(function* (
	line: Line,
	override: PriceOverride | undefined
) {
	const { tiers, minBuy, ...part } = yield* findPart(line, override);

	return {
		...line,
		...part,
		oneBoard: cost({ minBuy, tiers }, line.qty),
		fiveBoards: cost({ minBuy, tiers }, line.qty * BATCH_BOARDS)
	};
});

type PricedLine = Effect.Success<ReturnType<typeof priceLine>>;

function scenarioCost(
	priced: ReadonlyArray<PricedLine>,
	{ pcbUsd, assemblyUsd }: Quote,
	scenario: 'oneBoard' | 'fiveBoards'
) {
	const componentsUsd = round(priced.reduce((sum, line) => sum + line[scenario].usd, 0));

	return {
		pcbUsd,
		assemblyUsd,
		componentsUsd,
		totalUsd: round(pcbUsd + assemblyUsd + componentsUsd)
	};
}

const command = Command.make('price', { runId: runIdArgument }, ({ runId }) =>
	Effect.gen(function* () {
		const info = yield* readRunInfo(runId, RunFiles);

		if (!hasOrderFiles(info)) {
			yield* updateMetrics(runId, {
				boardCost: null,
				boardSizeMm: undefined,
				fixes: undefined,
				parts: undefined
			});

			return;
		}

		const fs = yield* FileSystem.FileSystem;
		const runDir = runDirectory(runId);

		const overrides = yield* Schema.decodeEffect(PriceOverrides)(
			yield* fs.readFileString(`${import.meta.dir}/part-prices.json`)
		);

		const priceOverrides = new Map(
			Object.entries(overrides).map(([mpn, override]) => [normalize(mpn), override])
		);

		const quote = yield* Schema.decodeEffect(PcbwayQuote)(
			yield* fs.readFileString(`${runDir}/pcbway-quote.json`)
		);

		const [width, height] = quote.options.size_mm.split('x').map(Number);
		const boardSizeMm = { width, height };

		const bom = yield* readBom(`${runDir}/output/${info.bom}`);
		const lcscColumn = bom.column(/lcsc/i);

		const lines: Line[] = bom.lines.flatMap(({ refs, qty, mpn, fitted, row }) =>
			fitted && qty > 0 && mpn
				? [{ refs, qty, mpn, lcsc: /^C\d+$/.test(row[lcscColumn] ?? '') ? row[lcscColumn]! : null }]
				: []
		);

		const priced = yield* Effect.forEach(
			lines,
			(line) => priceLine(line, priceOverrides.get(normalize(line.mpn))),
			{ concurrency: 4 }
		);

		const fiveBoards = scenarioCost(priced, quote.five, 'fiveBoards');

		const fixes = [
			...(quote.fixes ?? []),
			...priced.flatMap(({ refs, mpn, fixes = [] }) => fixes.map((fix) => ({ ...fix, refs, mpn })))
		];

		const boardCost = {
			afterFixes: fixes.length > 0,
			oneBoard: { pcbQty: quote.one.pcbQty, ...scenarioCost(priced, quote.one, 'oneBoard') },
			fiveBoards: { ...fiveBoards, perBoardUsd: round(fiveBoards.totalUsd / BATCH_BOARDS) },
			pricedAt: DateTime.formatIso(yield* DateTime.now),
			source:
				"PCB and assembly from PCBWay's instant quote (pcbway-quote.json), shipping excluded. One board means 5 bare PCBs with 1 assembled. Components (components-pricing.json) use LCSC prices at the required quantity or minimum order, with manual estimates from bench/part-prices.json when unavailable. Prices include any changes listed in fixes."
		};

		yield* fs.writeFileString(
			`${runDir}/components-pricing.json`,
			`${JSON.stringify(priced, null, '\t')}\n`
		);

		yield* Console.table(
			priced.map(({ mpn, source, buyMpn, oneBoard, fiveBoards }) => ({
				mpn,
				source,
				buyMpn,
				one: oneBoard.usd,
				five: fiveBoards.usd
			}))
		);

		const parts = {
			lines: priced.length,
			active: priced.filter(
				(line) => line.lifecycle === 'active' && isSamePart(line.mpn, line.buyMpn)
			).length,
			discontinued: priced.flatMap((line) =>
				line.lifecycle === 'discontinued' ? [line.buyMpn] : []
			),
			manualPrices: priced.filter((line) => !line.source.startsWith('LCSC ')).length
		};

		yield* updateMetrics(runId, { boardSizeMm, fixes, boardCost, parts, suppliers: undefined });
	})
);

if (import.meta.main)
	command.pipe(
		Command.run({ version: '0.0.0' }),
		Effect.provide(Layer.mergeAll(BunServices.layer, Lcsc.layer)),
		BunRuntime.runMain
	);
