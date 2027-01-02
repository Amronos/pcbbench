import { Effect, FileSystem, Schema } from 'effect';
import { byRef, readMetrics, readRun, type Footprint, type Point } from './board.ts';
import { parseCsv, readBom, splitRefs } from './bom.ts';
import { boundingBox, round } from './geometry.ts';
import { Fix } from './price.ts';
import { hasOrderFiles, RunFiles } from './runs.ts';
import { assessSourcing } from './sourcing.ts';

const PLACEMENT_TOLERANCE_MM = 0.5;

const CheckedMetrics = Schema.Struct({
	fixes: Schema.optionalKey(Schema.Array(Fix)),
	parts: Schema.optionalKey(Schema.Struct({ discontinued: Schema.Array(Schema.String) })),
	drc: Schema.Struct({ errors: Schema.Number, unconnectedItems: Schema.Number }),
	fab: Schema.optionalKey(
		Schema.Struct({
			layersDiffering: Schema.Array(Schema.String),
			layersMissing: Schema.Array(Schema.String)
		})
	)
});

export class CheckError extends Schema.TaggedError<CheckError>()('CheckError', {
	message: Schema.String
}) {}

export const readCheckedRun = Effect.fn('readCheckedRun')(function* (runId: string) {
	const run = yield* readRun(runId, RunFiles);

	const { drc, fab, fixes, parts } = yield* readMetrics(runId, CheckedMetrics).pipe(
		Effect.catchTag('SchemaError', () =>
			Effect.fail(new CheckError({ message: `Run inspect.ts and price.ts on ${runId} first` }))
		)
	);

	if (run.info.fabZip !== null && !fab)
		return yield* new CheckError({ message: `Run inspect.ts on ${runId} first` });

	const pricing = hasOrderFiles(run.info)
		? { fixes, discontinued: parts?.discontinued }
		: { fixes: [], discontinued: [] };

	if (!pricing.fixes || !pricing.discontinued)
		return yield* new CheckError({ message: `Run price.ts on ${runId} first` });

	const output = `${run.runDir}/output`;
	const bom = run.info.bom === null ? { lines: [] } : yield* readBom(`${output}/${run.info.bom}`);
	const byReference = new Map(run.footprints.map((footprint) => [footprint.ref, footprint]));

	return {
		...run,
		output,
		bom,
		fittedLines: bom.lines.filter((line) => line.fitted),
		byReference,
		fixes: pricing.fixes,
		discontinued: pricing.discontinued,
		drc,
		fab: fab ?? { layersDiffering: [], layersMissing: [] }
	};
});

export type CheckedRun = Effect.Success<ReturnType<typeof readCheckedRun>>;

function checkBom({ bom, parts, byReference }: CheckedRun) {
	const bomRefs = new Set(bom.lines.flatMap((line) => splitRefs(line.refs)));

	return {
		lines: bom.lines.length,
		partsNotInBom: parts.map((part) => part.ref).filter((ref) => !bomRefs.has(ref)),
		refsNotOnBoard: [...bomRefs].filter((ref) => !byReference.has(ref)).sort(byRef),
		qtyMismatchLines: bom.lines.flatMap((line) =>
			line.qty !== splitRefs(line.refs).length ? [line.refs] : []
		),
		linesWithoutMpn: bom.lines.filter((line) => line.fitted && !line.mpn).length
	};
}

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
	const { parts, byReference, info, output } = run;

	if (info.placement === null) return undefined;

	const files = yield* Effect.forEach([info.placement].flat(), (path) =>
		readPlacementFile(`${output}/${path}`)
	);

	const placed = files.flat();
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

function needsFixes(
	{ drc, fab, fixes, discontinued, info }: CheckedRun,
	placement: Effect.Success<ReturnType<typeof checkPlacement>>,
	{ issues, bomLines }: ReturnType<typeof assessSourcing>
) {
	const fixesIn = (area: 'fabSpec' | 'pcb') =>
		fixes.flatMap((fix) =>
			fix.area === area ? [fix.refs ? `${fix.refs}: ${fix.problem}` : fix.problem] : []
		);

	const listed = (label: string, refs: ReadonlyArray<string>) =>
		refs.length ? [`${label}: ${refs.join('; ')}`] : [];

	const placementRefs = placement && {
		...placement,
		positionOffByMoreThanHalfMm: placement.positionOffByMoreThanHalfMm.map(({ ref }) => ref)
	};

	return {
		fabNotes: fixesIn('fabSpec'),
		board: [
			...fixesIn('pcb'),
			...(drc.errors ? [`${drc.errors} DRC errors`] : []),
			...(drc.unconnectedItems ? [`${drc.unconnectedItems} unconnected items`] : []),
			...(info.fabZip === null
				? ['No fabrication archive']
				: [
						...listed('fab layers differing from the board', fab.layersDiffering),
						...listed('fab layers missing', fab.layersMissing)
					])
		],
		assembly: [
			...issues,
			...listed('Discontinued parts', discontinued),
			...(placementRefs
				? Object.entries(placementRefs).flatMap(([problem, refs]) =>
						listed(`placement ${problem}`, refs)
					)
				: ['No placement file'])
		],
		bomLines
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
	const sourcing = assessSourcing(run.fittedLines, run.parts, run.fixes);
	const placement = yield* checkPlacement(run);

	return {
		bom: run.info.bom === null ? undefined : checkBom(run),
		placement,
		needsFixes: needsFixes(run, placement, sourcing)
	};
});
