import { Effect, FileSystem, Schema } from 'effect';
import { dirname, join, resolve, sep } from 'node:path';
import { fillPrompt, type Run } from '../runs.ts';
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

export const prepare = Effect.fn('prepare')(function* (options: {
	id: string;
	directory: string;
	model: string;
	effort?: Run['effort'] | undefined;
}) {
	const fs = yield* FileSystem.FileSystem;
	const task = yield* findTask(options.id);
	const directory = resolve(options.directory);
	const parent = yield* fs.realPath(dirname(directory));

	if (parent === root || parent.startsWith(root + sep)) {
		return yield* new SuiteError({ message: 'Choose a new workspace outside the repository.' });
	}

	if (yield* fs.exists(directory))
		return yield* new SuiteError({ message: `Destination already exists: ${directory}` });

	const template = yield* fs.readFileString(join(root, task.prompt));
	const prompt = fillPrompt(template, options.model, options.effort);

	yield* fs.makeDirectory(directory);

	const brief = join(directory, 'prompt.md');
	yield* fs.writeFileString(brief, prompt, { flag: 'wx' });

	return { id: task.id, directory, prompt: brief };
});
