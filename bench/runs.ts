import { Effect, FileSystem, Schema } from 'effect';
import { Argument } from 'effect/cli';
import { createHash } from 'node:crypto';

export const ModelId = Schema.Literals(['opus-5.5', 'gpt-6.1-sol', 'fable-5.2']);

export type ModelId = typeof ModelId.Type;

export type Harness = 'codex-desktop' | 'codex-desktop-texttocad' | 'backplane' | 'sprocket';

export const TaskId = Schema.Literals(['rp2350-devboard']);

export type TaskId = typeof TaskId.Type;

export const TASKS = TaskId.literals;

export const ReasoningEffort = Schema.Literals(['low', 'medium', 'high', 'xhigh']);

export type Run = {
	id: string;
	task: TaskId;
	harness: Harness;
	model: ModelId;
	machine: 'mac' | 'linux';
	effort: typeof ReasoningEffort.Type;
	attempt: number;
};

export const GATEWAY_MODEL: Record<ModelId, string> = {
	'opus-5.5': 'vmc/opus-55',
	'gpt-6.1-sol': 'vmc/gpt-61-sol',
	'fable-5.2': 'vmc/fable-52'
};

export const BACKPLANE_CLI: Record<ModelId, 'claude' | 'codex'> = {
	'opus-5.5': 'claude',
	'gpt-6.1-sol': 'codex',
	'fable-5.2': 'claude'
};

export const MODELS = ModelId.literals;

export const WALL_CLOCK_LIMIT_HOURS = 12;

export const COST_LIMIT_USD: Record<ModelId, number> = {
	'opus-5.5': 100,
	'gpt-6.1-sol': 100,
	'fable-5.2': 250
};

export const COST_REVOKE_MARGIN_USD = 5;
export const BATCH_BOARDS = 5;

export const taskDirectory = (task: TaskId) => `${import.meta.dir}/tasks/${task}`;

class PromptError extends Schema.TaggedError<PromptError>()('PromptError', {
	message: Schema.String
}) {}

// A smoke suffix inherits the most specific registered setup, never the first prefix.
export function runSetup(id: string, runs: readonly Run[] = RUNS): Run | undefined {
	return runs
		.filter((run) => id === run.id || id.startsWith(`${run.id}--`))
		.toSorted((a, b) => b.id.length - a.id.length)[0];
}

export const renderPrompt = Effect.fn('renderPrompt')(function* (
	runId: string,
	harness: Harness,
	model: ModelId,
	promptFile: string | undefined,
	runs: readonly Run[] = RUNS
) {
	const setup = runSetup(runId, runs);

	if (setup && (setup.harness !== harness || setup.model !== model))
		return yield* new PromptError({
			message: `${runId} expects ${setup.harness} on ${setup.model}`
		});

	const listed = setup?.id === runId ? setup : undefined;
	const path = promptFile ?? (listed && `${taskDirectory(listed.task)}/prompt.md`);

	if (!path)
		return yield* new PromptError({
			message: `${runId} isn't in runs.ts, so pass a prompt file`
		});

	const template = yield* (yield* FileSystem.FileSystem).readFileString(path);

	const effort = setup?.effort ?? 'medium';
	const prompt = template.replaceAll('{{MODEL}}', model).replaceAll('{{EFFORT}}', effort);

	return {
		prompt,
		effort,
		provenance: {
			attempt: listed?.attempt,
			promptSha256: createHash('sha256').update(prompt).digest('hex')
		}
	};
});

// Harness version scripts print one `name=version` line per tool.
export const parseVersions = (output: string): Record<string, string> =>
	Object.fromEntries(
		output
			.split('\n')
			.filter((line) => line.includes('='))
			.map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])
	);

export const kicadFullVersion = (kicadCli: string) =>
	`$(${kicadCli} version --format about | sed -n 's/^Version: \\([^,]*\\).*/\\1/p')`;

export const minutesBetween = (startMs: number, endMs: number) =>
	Math.round((endMs - startMs) / 600) / 100;

export function run(
	task: TaskId,
	harness: Harness,
	model: ModelId,
	machine: Run['machine'],
	{ effort = 'medium', attempt = 1 }: Partial<Pick<Run, 'effort' | 'attempt'>> = {}
): Run {
	if (!Number.isSafeInteger(attempt) || attempt < 1)
		throw new RangeError(`Invalid attempt: ${attempt}`);

	const suffix = effort === 'medium' && attempt === 1 ? '' : `--${effort}--${attempt}`;

	return {
		id: `${task}/${harness}--${model}${suffix}`,
		task,
		harness,
		model,
		machine,
		effort,
		attempt
	};
}

export function registerRuns(runs: readonly Run[]) {
	const ids = new Set<string>();

	for (const { id } of runs) {
		if (ids.has(id)) throw new Error(`Duplicate run id: ${id}`);
		ids.add(id);
	}

	return runs;
}

export const RUNS = registerRuns([
	run('rp2350-devboard', 'codex-desktop', 'gpt-6.1-sol', 'mac'),
	run('rp2350-devboard', 'codex-desktop-texttocad', 'gpt-6.1-sol', 'mac'),
	run('rp2350-devboard', 'backplane', 'opus-5.5', 'linux'),
	run('rp2350-devboard', 'backplane', 'gpt-6.1-sol', 'linux'),
	run('rp2350-devboard', 'sprocket', 'opus-5.5', 'linux'),
	run('rp2350-devboard', 'sprocket', 'gpt-6.1-sol', 'linux'),
	run('rp2350-devboard', 'backplane', 'fable-5.2', 'linux')
]);

// Backplane records effort in summary.json; the other drivers use reasoning in result.json.
export function resultIdentity(run: Run) {
	const legacy = run.effort === 'medium' && run.attempt === 1;
	const attempt = Schema.Literal(run.attempt);
	const digest = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/));

	return Schema.Struct({
		runId: Schema.Literal(run.id),
		model: Schema.Literal(run.model),
		...(run.harness === 'backplane'
			? { effort: Schema.Literal(run.effort) }
			: {
					harness: Schema.Literal(run.harness),
					reasoning: Schema.Literal(run.effort)
				}),
		attempt: legacy ? Schema.optional(attempt) : attempt,
		promptSha256: legacy ? Schema.optional(digest) : digest
	});
}

export const runIdArgument = Argument.Literals(
	'run-id',
	RUNS.map((run) => run.id)
);

export const runArgument = Argument.ChoiceWithValue(
	'run-id',
	RUNS.map((run) => [run.id, run] as const)
);
