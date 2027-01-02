import { Effect, FileSystem } from 'effect';
import { ChildProcess } from 'effect/process';
import { run } from './command.ts';

// KiCad names each plotted file after its layer, as in board-F_Cu.gbr or board-PTH.drl.
const LAYER_IN_FILE_NAME =
	/[-_](F_Cu|B_Cu|In\d+_Cu|[FB]_Mask|[FB]_Paste|[FB]_Silkscreen|Edge_Cuts|N?PTH)\.\w+$/i;

const DPI = 1000;

// About 50 µm at 1000 dpi; absorbs the rounding when two exports place the same edge a pixel apart.
const TOLERANCE = 'Disk:2';
const MAX_DIFF_PERCENT = 0.1;

export function layerDifference(layer: string, unmatched: number, drawn: number) {
	const fraction = drawn ? unmatched / drawn : 0;

	// One missing via can round to 0% on a dense board. Only allow the spatial tolerance.
	if (layer === 'PTH' || layer === 'NPTH')
		return { percent: fraction * 100, differs: unmatched > 0 };

	const percent = Math.round(fraction * 10000) / 100;

	return { percent, differs: percent > MAX_DIFF_PERCENT };
}

const layerName = (token: string) =>
	/^n?pth$/i.test(token)
		? token.toUpperCase()
		: token
				.toLowerCase()
				.split('_')
				.map((word) => word[0]!.toUpperCase() + word.slice(1))
				.join('.');

// Files named after a board's custom layer names still state their layer in the X2 FileFunction attribute.
const LAYER_OF_FUNCTION = new Map([
	['Copper,Top', 'F.Cu'],
	['Copper,Bot', 'B.Cu'],
	['Soldermask,Top', 'F.Mask'],
	['Soldermask,Bot', 'B.Mask'],
	['Paste,Top', 'F.Paste'],
	['Paste,Bot', 'B.Paste'],
	['Legend,Top', 'F.Silkscreen'],
	['Legend,Bot', 'B.Silkscreen'],
	['Profile,NP', 'Edge.Cuts']
]);

function layerOfContents(text: string) {
	const [kind, ...rest] = text.match(/TF\.FileFunction,([^*\r\n]+)/)?.[1]?.split(',') ?? [];
	const inner = kind === 'Copper' && rest[1] === 'Inr' && rest[0]?.match(/^L(\d+)$/)?.[1];

	// Gerber X2 counts copper layers from the top, so In1 is L2.
	if (inner) return `In${Number(inner) - 1}.Cu`;

	if (kind === 'MixedPlating' && !text.includes('NonPlated')) return 'PTH';

	return LAYER_OF_FUNCTION.get(`${kind},${kind === 'Copper' ? rest[1] : rest[0]}`);
}

const layerFiles = Effect.fn('layerFiles')(function* (dir: string) {
	const fs = yield* FileSystem.FileSystem;
	const layers = new Map<string, string>();

	for (const file of yield* fs.glob('**/*', { root: dir })) {
		const path = `${dir}/${file}`;
		const token = file.match(LAYER_IN_FILE_NAME)?.[1];

		const layer = token
			? layerName(token)
			: /\.(g\w{1,2}|gbr|drl)$/i.test(file)
				? layerOfContents(yield* fs.readFileString(path))
				: undefined;

		if (layer) layers.set(layer, path);
	}

	return layers;
});

const litPixels = (...args: string[]) =>
	run(ChildProcess.make`convert ${args} -format ${'%[fx:mean*w*h]'} info:`).pipe(
		Effect.map(Number)
	);

// Pixels drawn in one image that the other doesn't cover, even after growing it by the tolerance.
const uncovered = (image: string, other: string) =>
	litPixels(
		image,
		'(',
		other,
		'-morphology',
		'Dilate',
		TOLERANCE,
		')',
		'-compose',
		'Minus_Src',
		'-composite'
	);

// The layer is drawn green and the outline red, so each image is framed by its own board outline whatever origin the export used.
// gerbv's PNG export paints clear-polarity objects (as in --subtract-soldermask) in the ink color; its SVG paints them white.
// Pixels that are green but not red are the layer's ink.
const renderLayer = Effect.fn('renderLayer')(function* (
	layer: string,
	edgeCuts: string,
	out: string
) {
	yield* run(
		ChildProcess.make`gerbv -x svg -D ${DPI} -b ${'#000000'} -f ${'#00FF00FF'} -f ${'#FF0000FF'} -o ${out}.svg ${layer} ${edgeCuts}`
	);
	yield* run(ChildProcess.make`rsvg-convert -b black -o ${out} ${out}.svg`);
	yield* run(
		ChildProcess.make`convert ${out} -channel RG -separate +channel -compose Minus_Dst -composite -threshold 50% ${out}`
	);

	const [width = 0, height = 0] = (yield* run(ChildProcess.make`identify -format "%w %h" ${out}`))
		.split(' ')
		.map(Number);

	return { width, height };
});

export const matchFab = Effect.fn('matchFab')(function* (
	kicadCli: string,
	board: string,
	fabZip: string,
	expectedLayers: ReadonlyArray<string>,
	work: string
) {
	const fs = yield* FileSystem.FileSystem;
	const [delivered, reexported] = [`${work}/delivered`, `${work}/reexported`];
	yield* fs.makeDirectory(reexported, { recursive: true });

	yield* run(
		ChildProcess.make({
			stdout: 'inherit',
			stderr: 'inherit'
		})`unzip -q -o ${fabZip} -d ${delivered}`
	);

	const deliveredFiles = yield* layerFiles(delivered);
	const useAuxOrigin = (yield* fs.readFileString(board)).includes('(useauxorigin yes)');
	// The board's own plot settings, so options such as reference designators on silkscreen match the agent's export.
	// Zones are refilled because saved fills can be stale, and the delivered files should match the design.
	yield* run(
		ChildProcess.make`${kicadCli} pcb export gerbers --board-plot-params --check-zones -o ${reexported}/ ${board}`
	);
	// gerbv draws routed slots and G85 slots differently, so slots use the delivered file's format.
	const deliveredPth = deliveredFiles.get('PTH');

	const ovalFormat =
		deliveredPth && /^M15$/m.test(yield* fs.readFileString(deliveredPth)) ? 'route' : 'alternate';

	yield* run(
		ChildProcess.make`${kicadCli} pcb export drill --excellon-separate-th --excellon-oval-format ${ovalFormat} --drill-origin ${useAuxOrigin ? 'plot' : 'absolute'} -u mm -o ${reexported}/ ${board}`
	);
	let reexportedFiles = yield* layerFiles(reexported);

	const unplotted = [...new Set([...expectedLayers, ...deliveredFiles.keys()])].filter(
		(layer) => !reexportedFiles.has(layer) && !layer.endsWith('PTH')
	);

	if (unplotted.length) {
		yield* run(
			ChildProcess.make`${kicadCli} pcb export gerbers --check-zones ${useAuxOrigin ? ['--use-drill-file-origin'] : []} -l ${unplotted.join(',')} -o ${reexported}/ ${board}`
		);
		reexportedFiles = yield* layerFiles(reexported);
	}

	const diffPercentByLayer: Record<string, number> = {};
	const layersDiffering: string[] = [];
	const [a, b] = [`${work}/delivered.png`, `${work}/reexported.png`];

	for (const [layer, file] of deliveredFiles) {
		const reference = reexportedFiles.get(layer);

		if (!reference) continue;

		const sizes = [
			yield* renderLayer(file, deliveredFiles.get('Edge.Cuts')!, a),
			yield* renderLayer(reference, reexportedFiles.get('Edge.Cuts')!, b)
		];

		const extent = [
			'-background',
			'black',
			'-gravity',
			'NorthWest',
			'-extent',
			`${Math.max(...sizes.map((size) => size.width))}x${Math.max(...sizes.map((size) => size.height))}`
		];

		yield* run(ChildProcess.make`convert ${a} ${extent} ${a}`);
		yield* run(ChildProcess.make`convert ${b} ${extent} ${b}`);
		const drawn = yield* litPixels(a, b, '-compose', 'Lighten', '-composite');
		const unmatched = drawn ? (yield* uncovered(a, b)) + (yield* uncovered(b, a)) : 0;
		const { percent, differs } = layerDifference(layer, unmatched, drawn);
		diffPercentByLayer[layer] = percent;

		if (differs) layersDiffering.push(layer);
	}

	return {
		diffPercentByLayer,
		layersDiffering,
		layersMissing: expectedLayers.filter((layer) => !deliveredFiles.has(layer))
	};
});
