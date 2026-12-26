import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Effect, Layer } from 'effect';
import { Command } from 'effect/cli';
import { updateMetrics } from './board.ts';
import { Digikey } from './digikey.ts';
import { Jlcpcb } from './jlcpcb.ts';
import { Lcsc } from './lcsc.ts';
import { checkDeliverables, measureBoard, readCheckedRun } from './measure.ts';
import { runArgument, type TaskId } from './runs.ts';
import { measure } from './tasks/rp2350-devboard/measure.ts';

// Tasks without a rubric get only the shared checks.
const measurements: Partial<Record<TaskId, typeof measure>> = { 'rp2350-devboard': measure };

const command = Command.make('check', { run: runArgument }, ({ run: { id, task } }) =>
	Effect.gen(function* () {
		const run = yield* readCheckedRun(id);
		const taskMeasure = measurements[task];
		const board = yield* measureBoard(run);
		const measured = taskMeasure ? { ...board, ...(yield* taskMeasure(run)) } : board;

		yield* updateMetrics(id, {
			...measured,
			deliverables: yield* checkDeliverables(run)
		});
	})
);

command.pipe(
	Command.run({ version: '0.0.0' }),
	Effect.provide(Layer.mergeAll(BunServices.layer, Lcsc.layer, Jlcpcb.layer, Digikey.layer)),
	BunRuntime.runMain
);
