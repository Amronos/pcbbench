import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, FileSystem, Schema } from 'effect';
import { Argument, Command } from 'effect/cli';
import { Report, Requirements, verifyPower } from './verify.ts';

Command.make(
	'check-power',
	{ loads: Argument.String('loads'), report: Argument.String('report') },
	Effect.fn(function* ({ loads, report }) {
		const fs = yield* FileSystem.FileSystem;

		const requirements = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Requirements))(
			yield* fs.readFileString(loads)
		);

		const result = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Report))(
			yield* fs.readFileString(report)
		);

		const verdict = verifyPower(requirements, result);

		yield* Console.log(JSON.stringify(verdict));

		if (!verdict.pass) process.exitCode = 1;
	})
).pipe(Command.run({ version: '0.0.0' }), Effect.provide(BunServices.layer), BunRuntime.runMain);
