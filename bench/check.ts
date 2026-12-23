import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Effect, Layer } from 'effect';
import { Command } from 'effect/cli';
import { updateMetrics } from './board.ts';
import { Digikey } from './digikey.ts';
import { Jlcpcb } from './jlcpcb.ts';
import { Lcsc } from './lcsc.ts';
import { checkDeliverables, measureBoard, readCheckedRun } from './measure.ts';
import { runArgument } from './runs.ts';
import { measure } from './tasks/rp2350-devboard/measure.ts';

const measurements = { 'rp2350-devboard': measure };

const command = Command.make('check', { run: runArgument }, ({ run: { id, task } }) =>
	Effect.gen(function* () {
		const run = yield* readCheckedRun(id);

		yield* updateMetrics(id, {
			...(yield* measureBoard(run)),
			...(yield* measurements[task](run)),
			deliverables: yield* checkDeliverables(run)
		});
	})
);

command.pipe(
	Command.run({ version: '0.0.0' }),
	Effect.provide(Layer.mergeAll(BunServices.layer, Lcsc.layer, Jlcpcb.layer, Digikey.layer)),
	BunRuntime.runMain
);
