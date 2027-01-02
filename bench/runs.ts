import { Effect, FileSystem, Schema } from 'effect';
import { Argument } from 'effect/cli';
import { createHash } from 'node:crypto';

export const ModelId = Schema.Literals(['opus-5.6', 'opus-5.5', 'gpt-6.3-astra']);

export type ModelId = typeof ModelId.Type;

export const TaskId = Schema.Literals(['rp2350-devboard', 'usb-nvme', 'pd-hub']);

export type TaskId = typeof TaskId.Type;

export const ReasoningEffort = Schema.Literals(['low', 'medium', 'high', 'xhigh']);

export const RunConfig = Schema.Struct({
	task: TaskId,
	harness: Schema.Literals(['claude-code', 'codex', 'backplane', 'sprocket']),
	model: ModelId,
	machine: Schema.Literal('linux'),
	effort: ReasoningEffort,
	attempt: Schema.Int.check(Schema.isGreaterThan(0))
});

export type Run = typeof RunConfig.Type & { id: string };

export type Harness = Run['harness'];

const DEFAULT_EFFORT = 'medium';

const isOriginal = (effort: Run['effort'], attempt: number) =>
	effort === DEFAULT_EFFORT && attempt === 1;

// The name Claude Code, Codex and Sprocket know each model by.
export const CLI_MODEL: Record<ModelId, string> = {
	'opus-5.6': 'claude-opus-5-6',
	'opus-5.5': 'claude-opus-5-5',
	'gpt-6.3-astra': 'gpt-6.3-astra'
};

export const CLI_SESSIONS = {
	claude: { source: '.claude/projects', saved: 'claude-projects' },
	codex: { source: '.codex/sessions', saved: 'codex-sessions' }
};

export const MODEL_CLI: Record<ModelId, keyof typeof CLI_SESSIONS> = {
	'opus-5.6': 'claude',
	'opus-5.5': 'claude',
	'gpt-6.3-astra': 'codex'
};

// USD per million tokens, from the Anthropic and OpenAI API pricing pages in December 2026.
type Rates = { input: number; cacheRead: number; cacheWrite: number; output: number };

export type ListPrices = Rates & {
	longContext?: Rates & { aboveInputTokens: number };
};

const OPUS_5_PRICES: ListPrices = {
	input: 4,
	cacheRead: 0.2,
	// Price every Opus cache write at the 1-hour rate, regardless of logged duration.
	cacheWrite: 8,
	output: 20
};

export const LIST_PRICES: Record<ModelId, ListPrices> = {
	'opus-5.6': OPUS_5_PRICES,
	'opus-5.5': OPUS_5_PRICES,
	'gpt-6.3-astra': {
		input: 8,
		cacheRead: 0.4,
		cacheWrite: 10,
		output: 40,
		longContext: {
			aboveInputTokens: 272_000,
			input: 16,
			cacheRead: 0.8,
			cacheWrite: 20,
			output: 60
		}
	}
};

export const MODELS = ModelId.literals;

export const WORK_FOLDER = 'project';
export const WALL_CLOCK_LIMIT_HOURS = 12;
export const BATCH_BOARDS = 5;

export const taskDirectory = (task: TaskId) => `${import.meta.dir}/tasks/${task}`;

class PromptError extends Schema.TaggedError<PromptError>()('PromptError', {
	message: Schema.String
}) {}

// A repeat's id can start with the original run's entire id.
export function runSetup(id: string, runs: readonly Run[] = RUNS): Run | undefined {
	return runs
		.filter((run) => id === run.id || id.startsWith(`${run.id}--`))
		.toSorted((a, b) => b.id.length - a.id.length)[0];
}

export function fillPrompt(
	template: string,
	model: string,
	effort: Run['effort'] = DEFAULT_EFFORT
) {
	return template.replaceAll('{{EFFORT}}', effort).replaceAll('{{MODEL}}', () => model);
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

	const effort = setup?.effort ?? DEFAULT_EFFORT;
	const prompt = fillPrompt(template, model, effort);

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
	{ effort = DEFAULT_EFFORT, attempt = 1 }: Partial<Pick<Run, 'effort' | 'attempt'>> = {}
): Run {
	const suffix = isOriginal(effort, attempt) ? '' : `--${effort}--${attempt}`;

	return {
		id: `${task}/${harness}--${model}${suffix}`,
		task,
		harness,
		model,
		machine: 'linux',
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

export const RUNS = registerRuns(
	TaskId.literals.flatMap((task) => [
		run(task, 'backplane', 'opus-5.6'),
		run(task, 'sprocket', 'opus-5.6'),
		run(task, 'claude-code', 'opus-5.6'),
		run(task, 'sprocket', 'gpt-6.3-astra'),
		run(task, 'backplane', 'gpt-6.3-astra'),
		run(task, 'codex', 'gpt-6.3-astra')
	])
);

export const PromptSha256 = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/));

const withProvenance = <Fields extends Schema.Struct.Fields>(run: Run, fields: Fields) =>
	Schema.Struct({
		...fields,
		runId: Schema.Literal(run.id),
		model: Schema.Literal(run.model),
		attempt: Schema.Literal(run.attempt),
		promptSha256: PromptSha256
	});

const harnessFields = (run: Run) => ({
	harness: Schema.Literal(run.harness),
	reasoning: Schema.Literal(run.effort)
});

export function resultIdentity<Fields extends Schema.Struct.Fields>(run: Run, fields: Fields) {
	return withProvenance(run, {
		...fields,
		...(run.harness === 'backplane' ? { effort: Schema.Literal(run.effort) } : harnessFields(run))
	});
}

// All a run needs for inspection. Unfinished boards have no fab files.
export const RunBoard = Schema.Struct({
	board: Schema.String,
	fabZip: Schema.NullOr(Schema.String),
	versions: Schema.StructWithRest(Schema.Struct({ kicad: Schema.String }), [
		Schema.Record(Schema.String, Schema.String)
	])
});

export const RunFiles = Schema.Struct({
	...RunBoard.fields,
	bom: Schema.NullOr(Schema.String),
	placement: Schema.NullOr(Schema.Union([Schema.String, Schema.NonEmptyArray(Schema.String)]))
});

export function hasOrderFiles({ bom, placement, fabZip }: typeof RunFiles.Type) {
	return bom !== null && placement !== null && fabZip !== null;
}

export function decodeRunInfo(run: Run, input: string) {
	const info = withProvenance(run, {
		...RunFiles.fields,
		...harnessFields(run),
		machine: Schema.Literal(run.machine)
	});

	return Schema.decodeSync(Schema.fromJsonString(info))(input);
}

export const runIdArgument = Argument.Literals(
	'run-id',
	RUNS.map((run) => run.id)
);

export const runArgument = Argument.ChoiceWithValue(
	'run-id',
	RUNS.map((run) => [run.id, run] as const)
);
