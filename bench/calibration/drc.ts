import { Effect, FileSystem, Schema } from 'effect';
import { ChildProcess } from 'effect/process';
import { basename } from 'node:path';
import { run } from '../command.ts';
import { DrcReport, floorRules, Project, summarizeDrc } from '../drc.ts';

// DRC as inspect.ts runs it: board minimums raised to PCBWay's, zones refilled, errors counted after classification.
export const flooredDrc = Effect.fn('flooredDrc')(function* (
	paths: { board: string; project: string },
	kicadCli: string,
	edit: (pcb: string) => string = (pcb) => pcb
) {
	const fs = yield* FileSystem.FileSystem;
	const work = yield* fs.makeTempDirectoryScoped({ prefix: 'pcbbench-calibration-' });
	const board = `${work}/${basename(paths.board)}`;
	const project = board.replace(/\.kicad_pcb$/, '.kicad_pro');

	yield* fs.writeFileString(board, edit(yield* fs.readFileString(paths.board)));
	const settings = yield* Schema.decodeEffect(Project)(yield* fs.readFileString(paths.project));
	yield* fs.writeFileString(project, JSON.stringify(floorRules(settings), null, 2));
	yield* run(
		ChildProcess.make`${kicadCli} pcb drc --format json --units mm --severity-error --severity-warning --refill-zones -o ${work}/drc.json ${board}`
	);

	return summarizeDrc(
		yield* Schema.decodeEffect(Schema.fromJsonString(DrcReport))(
			yield* fs.readFileString(`${work}/drc.json`)
		)
	);
}, Effect.scoped);

export type DrcSummary = Effect.Success<ReturnType<typeof flooredDrc>>;
