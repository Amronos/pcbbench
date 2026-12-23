import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parseBoard } from '@pcbbench/bench/board';
import { decodeRunInfo, RUNS } from '@pcbbench/bench/runs';
import { tasks as catalog } from '@pcbbench/bench/suite';
import { audit } from '@pcbbench/bench/rp2350/audit';
import { CONNECTOR_REVIEW } from '@pcbbench/bench/rp2350/connector-review';
import { rubric } from '@pcbbench/bench/rp2350/rubric';
import { STATUSES } from '@pcbbench/bench/rubric';
import type { ImageMetadata } from 'astro';
import { z } from 'astro/zod';
import type { Box, RenderInfo, RunRenders } from '../../scripts/renders';
import { byResult, ranks } from '../components/leaderboard/score';
import renderInfo from '../generated/renders.json';
import { HARNESSES, MACHINES, MODELS } from './catalog';
import { renderMarkdown } from './markdown';

// The build bundles this module elsewhere, so paths start from the site folder it runs in.
const REPO_ROOT = new URL('../', pathToFileURL(`${process.cwd()}/`));

const REPO = 'Amronos/pcbbench';

export const GITHUB = `https://github.com/${REPO}`;

const Refs = z.object({ refs: z.string(), mpn: z.string().nullable() });

const BusNets = z.object({ nets: z.array(z.string()) });

const Keepout = z.object({
	owner: z.string(),
	name: z.string(),
	layers: z.array(z.string()),
	copperInside: z.object({
		tracks: z.number(),
		vias: z.number(),
		zoneFills: z.array(z.string()),
		pads: z.array(z.string())
	})
});

const BoardCost = z.object({
	pcbUsd: z.number(),
	assemblyUsd: z.number(),
	componentsUsd: z.number(),
	totalUsd: z.number()
});

const Metrics = z.object({
	finishedAt: z.string(),
	minutes: z.number(),
	tokens: z.object({
		input: z.number(),
		cacheRead: z.number(),
		cacheWrite: z.number(),
		output: z.number()
	}),
	costUsd: z.number(),
	boardCost: z.object({
		afterFixes: z.boolean(),
		oneBoard: BoardCost,
		fiveBoards: BoardCost.extend({ perBoardUsd: z.number() })
	}),
	fixes: z.array(
		z.object({
			area: z.enum(['bom', 'fabSpec', 'pcb']),
			problem: z.string(),
			fix: z.string(),
			refs: z.string().optional()
		})
	),
	boardSizeMm: z.object({ width: z.number(), height: z.number() }),
	missing3dModels: z.object({ count: z.number(), refs: z.array(z.string()) }),
	bom: z.object({ lines: z.number() }),
	parts: z.object({
		inStockPercent: z.number(),
		notStocked: z.array(Refs.extend({ needed: z.number() })),
		discontinued: z.array(Refs.extend({ discontinuedAt: z.array(z.string()) }))
	}),
	drc: z.object({
		errors: z.number(),
		warnings: z.number(),
		unconnectedItems: z.number(),
		byType: z.record(z.string(), z.number()),
		shorts: z.array(z.array(z.string()))
	}),
	erc: z.object({ errors: z.number(), warnings: z.number() }),
	fab: z.object({ layersDiffering: z.array(z.string()), layersMissing: z.array(z.string()) }),
	placement: z.record(z.string(), z.array(z.unknown())),
	deliverables: z.record(z.string(), z.boolean()),
	needsFixes: z.object({
		fabNotes: z.array(z.string()),
		board: z.array(z.string()),
		assembly: z.array(z.string()),
		bomLines: z.object({ total: z.number(), needingFixes: z.array(z.string()) })
	}),
	features: z.record(z.string(), z.object({ status: z.string(), refs: z.array(z.string()) })),
	gates: z.record(
		z.string(),
		z.object({
			status: z.enum(STATUSES),
			reason: z.string(),
			refs: z.array(z.string())
		})
	),
	layout: z.object({
		thermal: z.object({
			pads: z.array(
				z.object({
					ref: z.string(),
					net: z.string(),
					vias: z.number(),
					minVias: z.number(),
					planeOnOtherLayer: z.boolean(),
					share: z.number()
				})
			)
		}),
		grounding: z.object({
			usb: BusNets,
			qspi: BusNets,
			microSd: BusNets
		}),
		silkscreen: z.object({
			minTextHeightMm: z.number(),
			texts: z.number(),
			textsBelowMin: z.number(),
			smallestTextMm: z.number()
		})
	}),
	design: z.object({
		decoupling: z.object({
			maxMm: z.number(),
			pinsWithin: z.number(),
			powerPins: z.number(),
			pins: z.array(
				z.object({
					pin: z.string(),
					pad: z.string(),
					net: z.string(),
					capacitor: z.string().nullable(),
					mm: z.number().nullable()
				})
			)
		}),
		battery: z.object({
			fuelGauges: z.array(z.string()),
			dividers: z.array(
				z.object({
					top: z.string(),
					bottom: z.string(),
					topOhms: z.number(),
					bottomOhms: z.number(),
					bufferedBy: z.string().nullable(),
					microampsAtFullCharge: z.number(),
					switchedBy: z.string().nullable()
				})
			)
		}),
		usb: z.object({
			dPlusNets: z.array(z.string()),
			dMinusNets: z.array(z.string()),
			dPlusMm: z.number(),
			dMinusMm: z.number(),
			mismatchMm: z.number(),
			vias: z.number(),
			pair: z.object({
				layer: z.string(),
				widthMm: z.number(),
				gapMm: z.number(),
				lengthMm: z.number()
			}),
			differentialOhms: z.number().nullable(),
			esd: z.array(z.string())
		}),
		antennaKeepout: z.object({ module: z.string(), keepouts: z.array(Keepout) })
	}),
	suppliers: z.object({
		lines: z.number(),
		linesWithValidNumber: z.number(),
		validPercent: z.record(z.string(), z.number())
	})
});

export type ScaledRender = {
	image: ImageMetadata;
	// Where the board outline sits in the image, as fractions of the image size.
	board: Box;
	pxPerMm: number;
};

const renderImages = import.meta.glob<{ default: ImageMetadata }>('../generated/renders/**/*.png', {
	eager: true
});

const renderEntries: Record<string, RunRenders> = renderInfo;

export const readText = (path: string) => readFile(new URL(path, REPO_ROOT), 'utf8');

const readJson = async (path: string) => JSON.parse(await readText(path));

const renderImage = (runId: string, file: string) =>
	renderImages[`../generated/renders/${runId}/${file}.png`].default;

function scaledRender(
	runId: string,
	file: string,
	entry: RenderInfo,
	boardMm: z.infer<typeof Metrics>['boardSizeMm']
): ScaledRender {
	if (!entry.board) throw new Error(`${runId} has no board measured in ${file}.png`);

	const { x, y, width, height } = entry.board;

	return {
		image: renderImage(runId, file),
		board: {
			x: x / entry.width,
			y: y / entry.height,
			width: width / entry.width,
			height: height / entry.height
		},
		pxPerMm: (width / boardMm.width + height / boardMm.height) / 2
	};
}

const outputUrl = (runId: string, path: string) =>
	`${GITHUB}/blob/main/runs/${runId}/output/${path}`;

async function loadRun(run: (typeof RUNS)[number]) {
	if (run.task !== 'rp2350-devboard')
		throw new Error(`${run.task} has no checks to score ${run.id}`);

	const connectorReview = CONNECTOR_REVIEW.get(run.id);

	if (!connectorReview) throw new Error(`${run.id} has no entry in connector-review.ts`);

	const dir = `runs/${run.id}`;
	const info = decodeRunInfo(run, await readText(`${dir}/info.json`));
	const metrics = Metrics.parse(await readJson(`${dir}/metrics.json`));
	const harness = HARNESSES[run.harness];
	const readme = await readText(`${dir}/output/README.md`);
	const renders = renderEntries[run.id];
	const boardPath = `${dir}/output/${info.board}`;
	const board = parseBoard(await readText(boardPath));
	const audited = audit(board, metrics);

	return {
		id: run.id,
		task: run.task,
		model: { id: run.model, ...MODELS[run.model] },
		harness: { id: run.harness, ...harness, about: harness.about(run.model) },
		machine: MACHINES[run.machine],
		effort: run.effort,
		attempt: run.attempt,
		boardPath,
		versions: info.versions,
		files: {
			info: `${GITHUB}/blob/main/${dir}/info.json`,
			output: `${GITHUB}/tree/main/${dir}/output`,
			board: outputUrl(run.id, info.board),
			bom: outputUrl(run.id, info.bom),
			placement: outputUrl(run.id, info.placement),
			fabZip: outputUrl(run.id, info.fabZip),
			metrics: `${GITHUB}/blob/main/${dir}/metrics.json`
		},
		metrics,
		audit: audited,
		grade: rubric(metrics, audited, connectorReview),
		totalTokens: Object.values(metrics.tokens).reduce((total, count) => total + count, 0),
		renders: {
			top: scaledRender(run.id, 'top', renders.top, metrics.boardSizeMm),
			bottom: scaledRender(run.id, 'bottom', renders.bottom, metrics.boardSizeMm),
			iso: renderImage(run.id, 'iso'),
			layers: renders.layers.map((layer) => ({
				name: layer.name,
				...scaledRender(run.id, `layers/${layer.file}`, layer, metrics.boardSizeMm)
			}))
		},
		readme: renderMarkdown(readme, {
			link: (path) => outputUrl(run.id, path),
			image: (path) =>
				`https://raw.githubusercontent.com/${REPO}/main/runs/${run.id}/output/${path}`
		})
	};
}

export type Run = Awaited<ReturnType<typeof loadRun>> & { rank: number | undefined };

// Ranked within their task, the same way as the leaderboard.
export const runs: Run[] = [
	...Map.groupBy(await Promise.all(RUNS.map(loadRun)), (run) => run.task).values()
]
	.flatMap((group) => {
		const positions = ranks(
			group.map(({ id, grade }) => ({
				runId: id,
				score: grade.score,
				success: grade.success.status
			}))
		);

		return group.map((run) => ({ ...run, rank: positions.get(run.id) }));
	})
	.toSorted((a, b) =>
		byResult(
			{ score: a.grade.score, success: a.grade.success.status },
			{ score: b.grade.score, success: b.grade.success.status }
		)
	);

export const tasks = await Promise.all(
	catalog.map(async (task) => ({
		...task,
		brief: await readText(task.prompt),
		runs: runs.filter((run) => run.task === task.id)
	}))
);

export type Task = (typeof tasks)[number];
