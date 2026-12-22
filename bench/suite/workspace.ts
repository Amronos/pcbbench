import { Effect, FileSystem, Schema } from 'effect';
import { dirname, join, resolve, sep } from 'node:path';
import { fillPrompt, type Run } from '../runs.ts';
import { qualify } from '../tasks/rp2350-devboard/qualification.ts';
import { tasks } from './catalog.ts';

const root = resolve(import.meta.dir, '../..');

class SuiteError extends Schema.TaggedError<SuiteError>()('SuiteError', {
	message: Schema.String
}) {}

export const findTask = Effect.fn('findTask')(function* (id: string) {
	const task = tasks.find((item) => item.id === id);

	if (!task) return yield* new SuiteError({ message: `Unknown task: ${id}. See suite list.` });

	return task;
});

type Workspace = { id: string; directory: string };

const workspace = Effect.fn('workspace')(function* ({ id, directory }: Workspace) {
	return { task: yield* findTask(id), directory: resolve(directory) };
});

export const prepare = Effect.fn('prepare')(function* (
	options: Workspace & { model: string; effort?: Run['effort'] | undefined }
) {
	const fs = yield* FileSystem.FileSystem;
	const { task, directory } = yield* workspace(options);
	const parent = yield* fs.realPath(dirname(directory));

	if (parent === root || parent.startsWith(root + sep)) {
		return yield* new SuiteError({ message: 'Choose a new workspace outside the repository.' });
	}

	if (yield* fs.exists(directory))
		return yield* new SuiteError({ message: `Destination already exists: ${directory}` });

	const template = yield* Schema.decodeUnknownEffect(Schema.NonEmptyString)(
		yield* fs.readFileString(join(root, task.prompt))
	);

	const prompt = fillPrompt(template, options.model, options.effort);

	if (prompt.includes('{{'))
		return yield* new SuiteError({ message: `Unresolved placeholder in ${task.id} prompt` });

	yield* fs.makeDirectory(directory);

	const brief = join(directory, 'prompt.md');
	yield* fs.writeFileString(brief, prompt, { flag: 'wx' });

	return { id: task.id, directory, prompt: brief };
});

const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const strings = Schema.Array(Schema.String);

const Metrics = Schema.fromJsonString(
	Schema.Struct({
		features: Schema.Record(Schema.String, Schema.Struct({ status: Schema.String })),
		gates: Schema.Record(Schema.String, Schema.Struct({ pass: Schema.Boolean })),
		erc: Schema.Struct({ errors: count }),
		drc: Schema.Struct({ errors: count, unconnectedItems: count }),
		needsFixes: Schema.Struct({
			fabNotes: strings,
			board: strings,
			assembly: strings,
			bomLines: Schema.Struct({ needingFixes: strings })
		})
	})
);

const qualificationStatus = { blocked: 'failed', unknown: 'unverified', pass: 'passed' } as const;

const qualification = Effect.fn('qualification')(function* (directory: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = join(directory, 'metrics.json');

	if (!(yield* fs.exists(path)))
		return {
			status: 'unverified',
			reason: 'Supply a run directory with saved metrics.json.'
		} as const;

	const metrics = yield* Schema.decodeUnknownEffect(Metrics)(yield* fs.readFileString(path));
	const { status, checks } = qualify(metrics);

	return { status: qualificationStatus[status], checks } as const;
});

export const check = Effect.fn('check')(function* (options: Workspace) {
	const { task, directory } = yield* workspace(options);
	const fs = yield* FileSystem.FileSystem;

	if ((yield* fs.stat(directory)).type !== 'Directory')
		return yield* new SuiteError({ message: `Expected a directory: ${directory}` });

	if (task.id === 'rp2350-devboard') return yield* qualification(directory);

	return { status: 'unverified', reason: `${task.id} has no rubric yet` } as const;
});
