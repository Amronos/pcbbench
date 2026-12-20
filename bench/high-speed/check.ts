import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect } from 'effect';
import { Argument, Command } from 'effect/cli';
import { Measurements, verify } from './verify.ts';

Command.make(
	'check-high-speed',
	{
		task: Argument.Literals('task', ['usb-nvme', 'pd-hub']),
		report: Argument.FileSchema('file', Measurements, { format: 'json' })
	},
	Effect.fn(function* ({ task, report }) {
		const verdict = verify(task, report);

		yield* Console.log(JSON.stringify(verdict));

		if (!verdict.pass) process.exitCode = 1;
	})
).pipe(Command.run({ version: '0.0.0' }), Effect.provide(BunServices.layer), BunRuntime.runMain);
