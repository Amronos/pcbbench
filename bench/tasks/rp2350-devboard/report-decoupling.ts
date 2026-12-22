import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, Schema } from 'effect';
import { Command, Flag } from 'effect/cli';
import { readRun } from '../../board.ts';
import { diagnose } from '../../decoupling.ts';
import { RUNS } from '../../runs.ts';
import { rp2350Pin } from './pins.ts';

class McuError extends Schema.TaggedError<McuError>()('McuError', { run: Schema.String }) {}

Command.make(
	'report-decoupling',
	{ summary: Flag.Boolean('summary').pipe(Flag.withDefault(false)) },
	Effect.fn(function* ({ summary }) {
		const rows = [];

		for (const { id, task } of RUNS) {
			if (task !== 'rp2350-devboard') continue;
			const { parts, copper, info } = yield* readRun(id);
			const mcus = parts.filter((part) => part.value === 'RP2350A');

			if (mcus.length !== 1) return yield* new McuError({ run: id });

			const report = diagnose(mcus[0]!, parts, copper, (pad) => {
				const name = rp2350Pin(pad);

				return /VDD$|^VREG_VIN$/.test(name) ? name : undefined;
			});

			rows.push(summary ? { id, ...report.coverage } : { id, board: info.board, ...report });
		}

		yield* Console.log(JSON.stringify(rows, null, 2));
	})
).pipe(Command.run({ version: '0.0.0' }), Effect.provide(BunServices.layer), BunRuntime.runMain);
