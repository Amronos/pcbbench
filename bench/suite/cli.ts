import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, Option, Schema } from 'effect';
import { Argument, Command, Flag } from 'effect/cli';
import { ReasoningEffort } from '../runs.ts';
import { tasks } from './catalog.ts';
import { check, findTask, prepare } from './workspace.ts';

const json = <A>(value: A) => Console.log(JSON.stringify(value, null, 2));
const id = Argument.String('id');

const workspace = {
	id,
	directory: Argument.String('directory').pipe(Argument.withSchema(Schema.NonEmptyString)),
	checkout: Flag.String('checkout').pipe(
		Flag.withDescription('Pinned local layout kit checkout (required for buck and iox32)'),
		Flag.optional,
		Flag.map(Option.getOrUndefined)
	)
};

const list = Command.make('list', {}, () =>
	json(tasks.map(({ id, name, mode, summary }) => ({ id, name, mode, summary })))
).pipe(Command.withDescription('List offline tasks'));

const show = Command.make('show', { id }, ({ id }) => findTask(id).pipe(Effect.flatMap(json))).pipe(
	Command.withDescription('Show the brief path, inputs and acceptance criteria')
);

const stage = Command.make(
	'prepare',
	{
		...workspace,
		model: Flag.String('model').pipe(
			Flag.withDescription('Model name for the subagent rule'),
			Flag.withSchema(Schema.NonEmptyString.check(Schema.isTrimmed()))
		),
		effort: Flag.Literals('effort', ReasoningEffort.literals).pipe(
			Flag.withDescription('Reasoning effort for the subagent rule (default: medium)'),
			Flag.optional,
			Flag.map(Option.getOrUndefined)
		)
	},
	(options) => prepare(options).pipe(Effect.flatMap(json))
).pipe(
	Command.withDescription('Stage prompt.md and inputs in a new directory outside the repository')
);

const verify = Command.make(
	'check',
	{
		...workspace,
		measurements: Flag.String('measurements').pipe(
			Flag.withDescription('Independent measurement JSON for usb-nvme or pd-hub'),
			Flag.optional,
			Flag.map(Option.getOrUndefined)
		)
	},
	Effect.fn(function* (options) {
		const result = yield* check(options);
		yield* json({ id: options.id, ...result });
		process.exitCode = { passed: 0, failed: 1, unverified: 3 }[result.status];
	})
).pipe(
	Command.withDescription(
		'Check a workspace or saved RP2350 run. Exit 0 passed, 1 failed, 2 tool/input error, 3 unverified.'
	)
);

Command.make('suite').pipe(
	Command.withSubcommands([list, show, stage, verify]),
	Command.run({ version: '0.0.0' }),
	Effect.catch((error) => {
		process.exitCode = 2;

		return json({ status: 'tool-error', message: error.message });
	}),
	Effect.provide(BunServices.layer),
	BunRuntime.runMain
);
