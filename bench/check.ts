import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Effect } from 'effect';
import { Command } from 'effect/cli';
import { updateMetrics } from './board.ts';
import { checkDeliverables, measureBoard, readCheckedRun } from './measure.ts';
import { runArgument, type TaskId } from './runs.ts';
import { measure } from './tasks/rp2350-devboard/measure.ts';

// Only RP2350 needs task-specific measurements beyond those read directly from the PCB.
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
	Effect.provide(BunServices.layer),
	BunRuntime.runMain
);
