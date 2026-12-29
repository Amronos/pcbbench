import { Effect, FileSystem, Schema } from 'effect';
import { byRef, readMetrics, readRun, type Footprint, type Pad, type Point } from './board.ts';
import { isSamePart, parseCsv, readBom, splitRefs } from './bom.ts';
import { Digikey, type DigikeyError } from './digikey.ts';
import { Jlcpcb } from './jlcpcb.ts';
import { Lcsc, type LcscError } from './lcsc.ts';
import { Fix } from './price.ts';
import { boundingBox, round } from './geometry.ts';
import { BATCH_BOARDS, RunFiles } from './runs.ts';

const PLACEMENT_TOLERANCE_MM = 0.5;

const SUPPLIERS: {
	name: string;
	column: RegExp;
	isNumberFor: (
		number: string,
		mpn: string
	) => Effect.Effect<boolean, LcscError | DigikeyError, Lcsc | Digikey>;
}[] = [
	{
		name: 'LCSC',
		column: /lcsc/i,
		isNumberFor: Effect.fnUntraced(function* (number: string, mpn: string) {
			const code = number.match(/\bC\d+\b/)?.[0];
			const product = code ? yield* Lcsc.use((lcsc) => lcsc.productByCode(code)) : null;

			return !!product && isSamePart(mpn, product.productModel);
		})
	},
	{
		name: 'Digi-Key',
		column: /digi-?key/i,
		isNumberFor: (number, mpn) => Digikey.use((digikey) => digikey.isNumberFor(number, mpn))
	},
	// There's no Mouser lookup, so any Mouser number counts.
	{ name: 'Mouser', column: /mouser/i, isNumberFor: () => Effect.succeed(true) }
];

// PCBWay's BOM template has no supplier columns, so some BOMs write "LCSC C90057" in the notes.
const supplierInNotes = (row: string[], supplier: string) =>
	(supplier === 'LCSC' && row.join(' ').match(/\bLCSC:? C\d+\b/)?.[0]) || '';

const CheckedMetrics = Schema.Struct({
	fixes: Schema.Array(Fix),
	drc: Schema.Struct({ errors: Schema.Number, unconnectedItems: Schema.Number }),
	fab: Schema.Struct({
		layersDiffering: Schema.Array(Schema.String),
		layersMissing: Schema.Array(Schema.String)
	})
});

const PricedLines = Schema.fromJsonString(
	Schema.Array(
		Schema.Struct({
			refs: Schema.String,
			qty: Schema.Number,
			mpn: Schema.String,
			buyMpn: Schema.String,
			source: Schema.String
		})
	)
);

export class CheckError extends Schema.TaggedError<CheckError>()('CheckError', {
	message: Schema.String
}) {}

const percent = (count: number, total: number) => Math.round((count / total) * 1000) / 10;
const hasValue = (cell = '') => /\w/.test(cell) && !/^(n\/?a|none|-)$/i.test(cell);

export const readCheckedRun = Effect.fn('readCheckedRun')(function* (runId: string) {
	const run = yield* readRun(runId, RunFiles);

	const { fixes, drc, fab } = yield* readMetrics(runId, CheckedMetrics).pipe(
		Effect.catchTag('SchemaError', () =>
			Effect.fail(new CheckError({ message: `Run inspect.ts and price.ts on ${runId} first` }))
		)
	);

	const output = `${run.runDir}/output`;
	const bom = yield* readBom(`${output}/${run.info.bom}`);
	const byReference = new Map(run.footprints.map((footprint) => [footprint.ref, footprint]));

	return {
		...run,
		output,
		bom,
		fittedLines: bom.lines.filter((line) => line.fitted),
		byReference,
		fixes,
		fixedBomLines: new Set(fixes.flatMap((fix) => (fix.area === 'bom' ? [fix.refs] : []))),
		drc,
		fab
	};
});

export type CheckedRun = Effect.Success<ReturnType<typeof readCheckedRun>>;

function checkBom({ bom, parts, byReference, fixedBomLines }: CheckedRun) {
	const bomRefs = new Set(bom.lines.flatMap((line) => splitRefs(line.refs)));

	return {
		lines: bom.lines.length,
		partsNotInBom: parts.map((part) => part.ref).filter((ref) => !bomRefs.has(ref)),
		refsNotOnBoard: [...bomRefs].filter((ref) => !byReference.has(ref)).sort(byRef),
		qtyMismatchLines: bom.lines.flatMap((line) =>
			line.qty !== splitRefs(line.refs).length ? [line.refs] : []
		),
		linesWithoutMpn: bom.lines.filter((line) => line.fitted && !line.mpn).length,
		linesFixed: fixedBomLines.size
	};
}

const checkSuppliers = Effect.fn('checkSuppliers')(function* ({ bom, fittedLines }: CheckedRun) {
	const validBySupplier = Object.fromEntries(SUPPLIERS.map(({ name }) => [name, 0]));
	const invalid = [];
	let linesWithValidNumber = 0;

	for (const line of fittedLines) {
		let hasValid = false;

		for (const { name, column, isNumberFor } of SUPPLIERS) {
			const number = line.row[bom.column(column)] ?? supplierInNotes(line.row, name);

			if (!hasValue(number)) continue;

			if (yield* isNumberFor(number, line.mpn)) {
				hasValid = true;
				validBySupplier[name] = (validBySupplier[name] ?? 0) + 1;
			} else invalid.push({ refs: line.refs, mpn: line.mpn, supplier: name, number });
		}

		if (hasValid) linesWithValidNumber++;
	}

	return {
		lines: fittedLines.length,
		validPercent: Object.fromEntries(
			Object.entries(validBySupplier).map(([name, count]) => [
				name,
				percent(count, fittedLines.length)
			])
		),
		linesWithValidNumber,
		invalid
	};
});

type Placed = { ref: string; x: number; y: number; rotation: number; side: 'top' | 'bottom' };

const readPlacementFile = Effect.fn('readPlacementFile')(function* (path: string) {
	const [header = [], ...rows] = parseCsv(
		yield* (yield* FileSystem.FileSystem).readFileString(path)
	);

	const column = (pattern: RegExp) => header.findIndex((name) => pattern.test(name));

	const columns = {
		ref: column(/designator|^ref(erence)?$/i),
		x: column(/^(mid|pos|center|centre)?[ _-]?x(\b|_)/i),
		y: column(/^(mid|pos|center|centre)?[ _-]?y(\b|_)/i),
		rotation: column(/^rot/i),
		side: column(/layer|side|^tb$/i)
	};

	if (Object.values(columns).some((index) => index < 0))
		return yield* new CheckError({
			message: `Unrecognized placement columns in ${path}: ${header.join(',')}`
		});

	const mmPer = /mil/i.test(header[columns.x]!)
		? 0.0254
		: /\bin(ch)?\b/i.test(header[columns.x]!)
			? 25.4
			: 1;

	const number = (cell = '') => parseFloat(cell.replace(/[^\d.eE+-]/g, ''));

	return rows.map((row): Placed => ({
		ref: row[columns.ref]!,
		x: number(row[columns.x]) * (/mil/i.test(row[columns.x] ?? '') ? 0.0254 : mmPer),
		y: number(row[columns.y]) * (/mil/i.test(row[columns.y] ?? '') ? 0.0254 : mmPer),
		rotation: number(row[columns.rotation]),
		side: /^(b|bot|bottom|back)$/i.test(row[columns.side] ?? '') ? 'bottom' : 'top'
	}));
});

const readPlacement = ({ output, info }: CheckedRun) =>
	Effect.forEach([info.placement].flat(), (path) => readPlacementFile(`${output}/${path}`)).pipe(
		Effect.map((files) => files.flat())
	);

const median = (values: number[]) =>
	values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

// Placement files may use the center of the part's pads or body instead of the footprint origin.
function placementPoints({ pads, body, x, y }: Footprint) {
	const candidates = [{ x, y }];

	for (const points of [pads, body]) {
		if (!points.length) continue;
		const [min, , max] = boundingBox(points);
		candidates.push({ x: (min!.x + max!.x) / 2, y: (min!.y + max!.y) / 2 });
	}

	return candidates;
}

// Placement files use their own origin and axis directions, so each side gets the axis signs and offset that fit best.
function fitSide(pairs: { placed: Placed; footprint: Footprint }[]) {
	const candidates = pairs.map(({ placed, footprint }) => ({
		placed,
		points: placementPoints(footprint)
	}));

	let best = { deviations: new Map<string, number>(), score: Infinity };

	for (const xSign of [1, -1]) {
		for (const ySign of [1, -1]) {
			const dx = median(pairs.map(({ placed, footprint }) => placed.x - xSign * footprint.x));
			const dy = median(pairs.map(({ placed, footprint }) => placed.y - ySign * footprint.y));

			const deviations = new Map(
				candidates.map(({ placed, points }) => {
					const distance = (point: Point) =>
						Math.hypot(placed.x - (xSign * point.x + dx), placed.y - (ySign * point.y + dy));

					return [placed.ref, Math.min(...points.map(distance))];
				})
			);

			const score = median([...deviations.values()]);

			if (score < best.score) best = { deviations, score };
		}
	}

	return best.deviations;
}

const checkPlacement = Effect.fn('checkPlacement')(function* (run: CheckedRun) {
	const { parts, byReference } = run;
	const placed = yield* readPlacement(run);
	const placedRefs = placed.map((entry) => entry.ref);

	const pairs = placed.flatMap((entry) => {
		const footprint = byReference.get(entry.ref);

		return footprint ? [{ placed: entry, footprint }] : [];
	});

	const deviations = new Map([
		...fitSide(pairs.filter((pair) => pair.footprint.side === 'top')),
		...fitSide(pairs.filter((pair) => pair.footprint.side === 'bottom'))
	]);

	const normalize = (degrees: number) => ((round(degrees, 1) % 360) + 360) % 360;

	return {
		// PCBWay only needs surface-mount parts in the placement file.
		smdPartsMissing: parts.flatMap((part) =>
			part.smd && !placedRefs.includes(part.ref) ? [part.ref] : []
		),
		refsNotOnBoard: placedRefs.filter((ref) => !byReference.has(ref)).sort(byRef),
		duplicateRefs: [
			...new Set(placedRefs.filter((ref, index) => placedRefs.indexOf(ref) !== index))
		].sort(byRef),
		wrongSide: pairs.flatMap(({ placed, footprint }) =>
			placed.side !== footprint.side ? [placed.ref] : []
		),
		positionOffByMoreThanHalfMm: [...deviations].flatMap(([ref, mm]) =>
			mm > PLACEMENT_TOLERANCE_MM ? [{ ref, mm: round(mm) }] : []
		),
		rotationDiffersFromBoard: pairs.flatMap(({ placed, footprint }) =>
			normalize(placed.rotation) !== normalize(footprint.rotation) ? [placed.ref] : []
		)
	};
});

// Some footprints leave mounting pads unnumbered, and some add unnumbered paste-only pads.
const isCopperPad = ({ number, type, layers }: Pad) =>
	number || (type !== 'np_thru_hole' && layers.some((layer) => layer.endsWith('.Cu')));

// Libraries differ in whether repeated contacts share a number and whether thermal vias count as pads, so either count may match.
const padCounts = (numbers: string[]) => ({ total: numbers.length, unique: new Set(numbers).size });

// These follow the maker's land pattern, which merges pins into the thermal pad, so they have fewer pads than LCSC's.
const MERGED_PAD_FOOTPRINTS = new Set(['Package_SON:VSON-8_3.3x3.3mm_P0.65mm_NexFET']);

const checkParts = Effect.fn('checkParts')(function* ({ runDir, byReference }: CheckedRun) {
	const [lcsc, jlcpcb, digikey] = [yield* Lcsc, yield* Jlcpcb, yield* Digikey];

	const priced = yield* Schema.decodeEffect(PricedLines)(
		yield* (yield* FileSystem.FileSystem).readFileString(`${runDir}/components-pricing.json`)
	);

	const notStocked = [];
	const discontinued = [];
	const padCountMismatches = [];

	for (const line of priced) {
		const needed = line.qty * BATCH_BOARDS;
		const code = line.source.match(/^LCSC (C\d+)$/)?.[1] ?? null;
		const product = code ? yield* lcsc.productByCode(code) : null;

		if (code && !product) return yield* new CheckError({ message: `LCSC has no ${code}` });
		const lcscStock = product?.stockNumber ?? 0;
		const jlcpcbStock = yield* jlcpcb.stock(line.buyMpn, code);
		const digikeyPart = yield* digikey.part(line.buyMpn);

		if (Math.max(lcscStock, jlcpcbStock, digikeyPart.stock) < needed)
			notStocked.push({
				refs: line.refs,
				mpn: line.mpn,
				lcsc: code,
				lcscStock,
				jlcpcbStock,
				digikeyStock: digikeyPart.stock,
				needed
			});

		const discontinuedAt = [
			...(product?.productCycle === 'stop_product' ? ['LCSC'] : []),
			...(digikeyPart.discontinued ? ['Digi-Key'] : [])
		];

		if (discontinuedAt.length)
			discontinued.push({ refs: line.refs, mpn: line.mpn, lcsc: code, discontinuedAt });

		if (!product) continue;
		const supplierNumbers = yield* lcsc.footprintPadNumbers(product);

		if (!supplierNumbers.length) continue;
		const supplierPads = padCounts(supplierNumbers);

		// Connector libraries disagree on whether shield tabs and doubled contacts are separate pads.
		for (const ref of splitRefs(line.refs).filter((ref) => !ref.startsWith('J'))) {
			const footprint = byReference.get(ref);

			if (footprint && MERGED_PAD_FOOTPRINTS.has(footprint.libId)) continue;

			const footprintPads = padCounts(
				footprint?.pads.filter(isCopperPad).map((pad) => pad.number) ?? []
			);

			if (
				footprintPads.total !== supplierPads.total &&
				footprintPads.unique !== supplierPads.unique
			) {
				padCountMismatches.push({
					ref,
					mpn: line.mpn,
					lcsc: code,
					package: product.encapStandard,
					footprintPads,
					supplierFootprintPads: supplierPads
				});
			}
		}
	}

	return {
		lines: priced.length,
		inStockPercent: percent(priced.length - notStocked.length, priced.length),
		notStocked,
		discontinued,
		padCountMismatches
	};
});

type Checks = {
	bom: ReturnType<typeof checkBom>;
	placement: Effect.Success<ReturnType<typeof checkPlacement>>;
	parts: Effect.Success<ReturnType<typeof checkParts>>;
};

function needsFixes(
	{ bom, fittedLines, fixes, fixedBomLines, drc, fab }: CheckedRun,
	{ bom: bomCheck, placement, parts: partsCheck }: Checks
) {
	const fixesIn = (...areas: Fix['area'][]) =>
		fixes.flatMap((fix) =>
			areas.includes(fix.area) ? [fix.refs ? `${fix.refs}: ${fix.problem}` : fix.problem] : []
		);

	const listed = (label: string, refs: ReadonlyArray<string>) =>
		refs.length ? [`${label}: ${refs.join('; ')}`] : [];

	const placementRefs = {
		...placement,
		positionOffByMoreThanHalfMm: placement.positionOffByMoreThanHalfMm.map(({ ref }) => ref)
	};

	const refsNeedingFixes = new Set([
		...[...fixedBomLines].flatMap((refs) => splitRefs(refs ?? '')),
		...partsCheck.notStocked.flatMap((line) => splitRefs(line.refs)),
		...partsCheck.padCountMismatches.map((mismatch) => mismatch.ref),
		...bom.lines
			.filter((line) => !line.mpn || bomCheck.qtyMismatchLines.includes(line.refs))
			.flatMap((line) => splitRefs(line.refs))
	]);

	return {
		fabNotes: fixesIn('fabSpec'),
		board: [
			...fixesIn('pcb'),
			...(drc.errors ? [`${drc.errors} DRC errors`] : []),
			...(drc.unconnectedItems ? [`${drc.unconnectedItems} unconnected items`] : []),
			...listed('fab layers differing from the board', fab.layersDiffering),
			...listed('fab layers missing', fab.layersMissing)
		],
		assembly: [
			...fixesIn('bom'),
			// Fixed lines are checked by their delivered MPN, which the fix replaces.
			...listed(
				`not stocked for ${BATCH_BOARDS} boards`,
				partsCheck.notStocked.flatMap((line) => (fixedBomLines.has(line.refs) ? [] : [line.refs]))
			),
			...listed(
				'pad count differs from the part',
				partsCheck.padCountMismatches.map((mismatch) => mismatch.ref)
			),
			...listed('parts not in the BOM', bomCheck.partsNotInBom),
			...(bomCheck.linesWithoutMpn ? [`${bomCheck.linesWithoutMpn} BOM lines without an MPN`] : []),
			...listed('BOM lines with the wrong Qty', bomCheck.qtyMismatchLines),
			...Object.entries(placementRefs).flatMap(([problem, refs]) =>
				listed(`placement ${problem}`, refs)
			)
		],
		bomLines: {
			total: fittedLines.length,
			needingFixes: fittedLines.flatMap((line) =>
				splitRefs(line.refs).some((ref) => refsNeedingFixes.has(ref)) ? [line.refs] : []
			)
		}
	};
}

export const checkDeliverables = Effect.fn('checkDeliverables')(function* ({
	board,
	output
}: CheckedRun) {
	const fs = yield* FileSystem.FileSystem;
	const project = board.replace(/\.kicad_pcb$/, '');
	const fabDir = `${output}/fab`;

	return {
		readme: yield* fs.exists(`${output}/README.md`),
		schematic: yield* fs.exists(`${project}.kicad_sch`),
		projectFile: yield* fs.exists(`${project}.kicad_pro`),
		fabFolder:
			(yield* fs.exists(fabDir)) &&
			(yield* fs.readDirectory(fabDir, { recursive: true })).length > 0
	};
});

export const measureBoard = Effect.fn('measureBoard')(function* (run: CheckedRun) {
	const checks = {
		bom: checkBom(run),
		placement: yield* checkPlacement(run),
		parts: yield* checkParts(run)
	};

	return {
		...checks,
		suppliers: yield* checkSuppliers(run),
		needsFixes: needsFixes(run, checks)
	};
});
