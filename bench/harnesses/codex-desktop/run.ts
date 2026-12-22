import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, DateTime, Effect, FileSystem, Option, Predicate, Schedule, Schema } from 'effect';
import { Argument, Command, Flag } from 'effect/cli';
import { ChildProcess } from 'effect/process';
import { homedir } from 'node:os';
import { exec, run as runCommand } from '../../command.ts';
import {
	GATEWAY_MODEL,
	ModelId,
	PromptSha256,
	ReasoningEffort,
	RunConfig,
	runSetup,
	RUNS,
	WALL_CLOCK_LIMIT_HOURS,
	kicadFullVersion,
	parseVersions,
	renderPrompt
} from '../../runs.ts';

const WORK_DIR = `${homedir()}/pcbbench-run`;
const HERE = import.meta.dir;
const POLL = '1 minute';
const QUIT_APP = `osascript -e 'quit app "ChatGPT"' || true`;

// The offsets put the click on the composer's send button, measured in a full-screen window on a 1024x768 display.
// Return inside a Markdown list in the composer may add a list item instead of sending.
const CLICK_SEND = `ObjC.import('CoreGraphics');
const win = Application('System Events').processes.byName('ChatGPT').windows[0];
const [x, y] = win.position();
const [width, height] = win.size();
const point = $.CGPointMake(x + width - 43, y + height - 102);
for (const type of [$.kCGEventMouseMoved, $.kCGEventLeftMouseDown, $.kCGEventLeftMouseUp]) {
	$.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, type, point, $.kCGMouseButtonLeft));
	delay(0.1);
}`;

const Outcome = Schema.Literals(['task_complete', 'turn_aborted', 'wall_clock_limit']);

const Result = Schema.Struct({
	runId: Schema.String,
	harness: Schema.Literal('codex-desktop'),
	model: ModelId,
	reasoning: ReasoningEffort,
	attempt: Schema.optional(RunConfig.fields.attempt),
	promptSha256: Schema.optional(PromptSha256),
	versions: Schema.Record(Schema.String, Schema.String),
	startedAt: Schema.String,
	rollout: Schema.String,
	finishedAt: Schema.optional(Schema.String),
	outcome: Schema.optional(Outcome)
});

type Result = typeof Result.Type;

type Run = { runId: string; model: ModelId; resultDir: string };

class MacError extends Schema.TaggedError<MacError>()('MacError', {
	message: Schema.String
}) {}

const resultJson = (result: Result) => `${JSON.stringify(result, null, '\t')}\n`;

const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));

const sh = Effect.fn('sh')(function* (script: string, { check = true } = {}) {
	const command = ChildProcess.make('bash', ['-c', `set -euo pipefail\n${script}`], {
		stdin: 'ignore',
		stderr: 'inherit'
	});

	const stdout = check ? yield* runCommand(command) : (yield* exec(command)).stdout;

	return stdout.trim();
});

const shellQuote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

const screenshot = (path: string) => sh(`screencapture -x ${shellQuote(path)}`);

const MAC_RUNS = RUNS.filter((run) => run.machine === 'mac');

// A suffix such as --smoke reuses a benchmark run's setup under its own id.
function parseRunId(runId: string): Option.Option<Run> {
	const base = runSetup(runId, MAC_RUNS);

	if (!base) return Option.none();

	return Option.some({
		runId,
		model: base.model,
		resultDir: `${homedir()}/pcbbench-results/${runId}`
	});
}

const start = Effect.fn('start')(function* (
	run: Run,
	keyFile: string,
	promptFile: string | undefined
) {
	const fs = yield* FileSystem.FileSystem;
	const { runId } = run;
	yield* fs.makeDirectory(run.resultDir, { recursive: true });

	const { prompt, effort, provenance } = yield* renderPrompt(
		runId,
		'codex-desktop',
		run.model,
		promptFile
	);

	if (provenance.attempt && (yield* fs.exists(`${run.resultDir}/result.json`)))
		return yield* new MacError({
			message: `${runId} already started. Use wait or register a new attempt.`
		});

	yield* fs.writeFileString(`${run.resultDir}/prompt.md`, prompt);

	const config = (yield* fs.readFileString(`${HERE}/config.toml`))
		.replaceAll('__MODEL__', GATEWAY_MODEL[run.model])
		.replaceAll('__EFFORT__', effort)
		.replaceAll('__RUN_ID__', runId)
		.replaceAll('__WORK_DIR__', WORK_DIR);

	const leftovers = yield* sh(
		`mkdir -p ${WORK_DIR} ~/.codex/sessions; ls -A ${WORK_DIR}; find ~/.codex/sessions -type f`
	);

	if (leftovers)
		return yield* new MacError({
			message: `This Mac has an earlier run's files; run reset.sh first:\n${leftovers}`
		});
	yield* fs.writeFileString(`${homedir()}/.codex/config.toml`, config);

	yield* Console.log('Starting the app');
	const link = `codex://new?prompt=${encodeURIComponent(prompt)}&path=${encodeURIComponent(WORK_DIR)}`;
	yield* sh(`${QUIT_APP}
sleep 3
launchctl setenv AI_GATEWAY_API_KEY "$(tr -d '[:space:]' < ${shellQuote(keyFile)})"
rm ${shellQuote(keyFile)}
open -a ChatGPT
sleep 20
open ${shellQuote(link)}
sleep 5`);
	yield* screenshot(`${run.resultDir}/filled.png`);
	yield* sh(`osascript -l JavaScript -e ${shellQuote(CLICK_SEND)}`);
	yield* Effect.sleep('10 seconds');
	yield* screenshot(`${run.resultDir}/started.png`);

	const rollout = yield* sh(
		'sleep 20; find ~/.codex/sessions -name "rollout-*.jsonl" | sort | head -1'
	);

	if (!rollout)
		return yield* new MacError({
			message: `No rollout appeared; check ${run.resultDir}/started.png`
		});

	const versions = parseVersions(
		yield* sh(`echo "chatgpt=$(defaults read /Applications/ChatGPT.app/Contents/Info CFBundleShortVersionString)"
echo "codex=$(/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex --version)"
echo "kicad=${kicadFullVersion('/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli')}"`)
	);

	const result: Result = {
		runId,
		harness: 'codex-desktop',
		model: run.model,
		reasoning: effort,
		...provenance,
		versions,
		startedAt: yield* now,
		rollout
	};

	yield* fs.writeFileString(`${run.resultDir}/result.json`, resultJson(result));
	yield* Console.log(`Started ${runId}; rollout ${rollout}`);
	yield* wait(run);
});

const wait = Effect.fn('wait')(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const resultPath = `${run.resultDir}/result.json`;

	const result = yield* Schema.decodeEffect(Schema.fromJsonString(Result))(
		yield* fs.readFileString(resultPath)
	);

	// The deadline comes from result.json, so a restarted `wait` keeps the run's original limit.
	const deadline = DateTime.add(DateTime.makeUnsafe(result.startedAt), {
		hours: WALL_CLOCK_LIMIT_HOURS
	});

	const poll = Effect.gen(function* () {
		const status = yield* sh(
			`grep -oE '"type":"(task_complete|turn_aborted)"' ${result.rollout} | tail -1 | cut -d'"' -f4 || true
grep '"type":"token_count"' ${result.rollout} | tail -1 | grep -oE '"total_token_usage":\\{[^}]*\\}' || true`,
			{ check: false }
		);

		const end = status.match(/^(task_complete|turn_aborted)$/m)?.[1];
		const usage = status.match(/"total_token_usage".*/)?.[0];
		const checkedAt = yield* DateTime.now;
		yield* Console.log(`${DateTime.formatIso(checkedAt)} ${usage ?? 'no token usage yet'}`);

		if (end === 'task_complete' || end === 'turn_aborted') return end;

		if (DateTime.isGreaterThan(checkedAt, deadline)) {
			yield* sh(QUIT_APP);

			return 'wall_clock_limit' as const;
		}
	});

	const outcome =
		result.outcome ??
		(yield* poll.pipe(
			Effect.repeat({ schedule: Schedule.spaced(POLL), until: Predicate.isNotUndefined })
		));

	const finishedAt = yield* now;
	yield* screenshot(`${run.resultDir}/finished.png`).pipe(
		Effect.catch((error) => Console.error(`Final screenshot failed: ${error}`))
	);
	yield* sh('launchctl unsetenv AI_GATEWAY_API_KEY');
	yield* sh(`rsync -a ~/.codex/sessions/ ${shellQuote(`${run.resultDir}/codex-sessions/`)}`);
	yield* fs.writeFileString(resultPath, resultJson({ ...result, outcome, finishedAt }));
	yield* Console.log(`${run.runId} ended with ${outcome}; results in ${run.resultDir}`);
});

const runId = Argument.String('run-id').pipe(
	Argument.filterMap(
		parseRunId,
		() =>
			`a mac run id from runs.ts with an optional --suffix: ${MAC_RUNS.map((run) => run.id).join(', ')}`
	)
);

Command.make('codex-desktop').pipe(
	Command.withSubcommands([
		Command.make(
			'start',
			{
				run: runId,
				keyFile: Flag.String('key-file'),
				promptFile: Argument.String('smoke-test-prompt-file').pipe(Argument.optional)
			},
			({ run, keyFile, promptFile }) => start(run, keyFile, Option.getOrUndefined(promptFile))
		),
		Command.make('wait', { run: runId }, ({ run }) => wait(run))
	]),
	Command.run({ version: '0.0.0' }),
	Effect.provide(BunServices.layer),
	BunRuntime.runMain
);
