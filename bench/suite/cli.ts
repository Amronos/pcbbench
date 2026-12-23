import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, Option, Schema } from 'effect';
import { Argument, Command, Flag } from 'effect/cli';
import { ReasoningEffort } from '../runs.ts';
import { tasks } from './catalog.ts';
import { findTask, prepare } from './workspace.ts';

const json = <A>(value: A) => Console.log(JSON.stringify(value, null, 2));
const id = Argument.String('id');

const workspace = {
	id,
	directory: Argument.String('directory').pipe(Argument.withSchema(Schema.NonEmptyString))
};

const list = Command.make('list', {}, () =>
	json(tasks.map(({ id, name, summary }) => ({ id, name, summary })))
).pipe(Command.withDescription('List offline tasks'));

const show = Command.make('show', { id }, ({ id }) => findTask(id).pipe(Effect.flatMap(json))).pipe(
	Command.withDescription('Show the task and its brief path')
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
).pipe(Command.withDescription('Stage prompt.md in a new directory outside the repository'));

Command.make('suite').pipe(
	Command.withSubcommands([list, show, stage]),
	Command.run({ version: '0.0.0' }),
	Effect.catch((error) => {
		process.exitCode = 2;

		return json({ status: 'tool-error', message: error.message });
	}),
	Effect.provide(BunServices.layer),
	BunRuntime.runMain
);
