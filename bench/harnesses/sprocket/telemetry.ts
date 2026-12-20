import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, DateTime, Effect, FileSystem, Schema } from 'effect';
import { Argument, Command } from 'effect/cli';
import { summarize } from '../../telemetry/sprocket.ts';

const Result = Schema.fromJsonString(
	Schema.Struct({
		threadId: Schema.NonEmptyString,
		sprocketRunId: Schema.NonEmptyString,
		startedAt: Schema.DateTimeUtcFromString,
		finishedAt: Schema.optional(Schema.DateTimeUtcFromString),
		activeMinutes: Schema.optional(Schema.Number)
	})
);

class TraceError extends Schema.TaggedError<TraceError>()('TraceError', {
	message: Schema.String
}) {}

export const report = Effect.fn('report')(function* (dir: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = `${dir}/sprocket/result.json`;

	const run = (yield* fs.exists(path))
		? yield* Schema.decodeEffect(Result)(yield* fs.readFileString(path))
		: undefined;

	const pattern = run ? 'sprocket-transcripts/*/*/parts/*.jsonl' : 'parts/*.jsonl';

	const files = (yield* fs.glob(pattern, { root: dir })).filter(
		(file) => !run || file.split('/')[2] === run.threadId
	);

	if (run && new Set(files.map((file) => file.split('/')[1])).size > 1)
		return yield* new TraceError({ message: 'Multiple accounts match this thread' });

	const chunks = yield* Effect.forEach(files.sort(), (file) => fs.readFileString(`${dir}/${file}`));

	const trace = summarize(
		chunks.flatMap((chunk) => chunk.split('\n')),
		run?.sprocketRunId
	);

	if (!trace.parts)
		return yield* new TraceError({ message: 'No readable transcript parts for this run' });

	return {
		scope: run ? 'run' : 'thread',
		elapsedMs: run?.finishedAt
			? DateTime.toEpochMillis(run.finishedAt) - DateTime.toEpochMillis(run.startedAt)
			: null,
		activeMinutes: run?.activeMinutes ?? null,
		...trace
	};
});

if (import.meta.main)
	Command.make('telemetry', { dir: Argument.String('logs-or-thread-directory') }, ({ dir }) =>
		report(dir).pipe(Effect.flatMap((summary) => Console.log(JSON.stringify(summary, null, 2))))
	).pipe(Command.run({ version: '0.0.0' }), Effect.provide(BunServices.layer), BunRuntime.runMain);
