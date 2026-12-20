import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect } from 'effect';
import { Argument, Command } from 'effect/cli';
import { Report, Requirements, verifyPower } from './verify.ts';

Command.make(
	'check-power',
	{
		loads: Argument.FileSchema('loads', Requirements, { format: 'json' }),
		report: Argument.FileSchema('report', Report, { format: 'json' })
	},
	Effect.fn(function* ({ loads, report }) {
		const verdict = verifyPower(loads, report);

		yield* Console.log(JSON.stringify(verdict));

		if (!verdict.pass) process.exitCode = 1;
	})
).pipe(Command.run({ version: '0.0.0' }), Effect.provide(BunServices.layer), BunRuntime.runMain);
