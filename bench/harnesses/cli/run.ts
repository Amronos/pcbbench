import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Clock, Console, Effect, FileSystem, Option, Schema, Stream } from 'effect';
import { Argument, Command } from 'effect/cli';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import { homedir } from 'node:os';
import { startRecorder } from '../../recording/recorder.ts';
import {
	CLI_MODEL,
	MODEL_CLI,
	MODELS,
	WALL_CLOCK_LIMIT_HOURS,
	WORK_FOLDER,
	minutesBetween,
	renderPrompt,
	type ModelId,
	type Run
} from '../../runs.ts';

const HOME = homedir();
const WORK_DIR = `${HOME}/${WORK_FOLDER}`;
const KICAD_PYTHON = `${HOME}/.local/share/pcbbench/kipy/bin/python`;

class CliError extends Schema.TaggedError<CliError>()('CliError', {
	message: Schema.String
}) {}

type Cli = {
	harness: Run['harness'];
	loginStatus: string[];
	login: string;
	sessions: string;
	savedSessions: string;
	args: (model: string, effort: Run['effort'], prompt: string) => string[];
	env: (model: string, effort: Run['effort']) => Record<string, string>;
	config?: (model: string, effort: Run['effort']) => string;
};

const CLIS: Record<'claude' | 'codex', Cli> = {
	claude: {
		harness: 'claude-code',
		loginStatus: ['auth', 'status'],
		login: 'claude auth login',
		sessions: `${HOME}/.claude/projects`,
		savedSessions: 'claude-projects',
		args: (model, effort, prompt) => [
			'-p',
			'--dangerously-skip-permissions',
			'--model',
			model,
			'--effort',
			effort,
			'--output-format',
			'stream-json',
			'--verbose',
			prompt
		],
		env: (model, effort) => ({
			ANTHROPIC_DEFAULT_OPUS_MODEL: model,
			ANTHROPIC_DEFAULT_SONNET_MODEL: model,
			ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
			CLAUDE_CODE_SUBAGENT_MODEL: model,
			CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1',
			CLAUDE_CODE_SUBAGENT_EFFORT: effort,
			// By default `claude -p` stops subagents still running 10 minutes after the main agent's turn.
			CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '0',
			CLAUDE_CODE_RETRY_WATCHDOG: '1',
			API_TIMEOUT_MS: '1800000',
			// The account's own connectors aren't part of the benchmark.
			ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
			DISABLE_AUTOUPDATER: '1'
		})
	},
	codex: {
		harness: 'codex',
		loginStatus: ['login', 'status'],
		login: 'codex login --device-auth',
		sessions: `${HOME}/.codex/sessions`,
		savedSessions: 'codex-sessions',
		args: (_model, _effort, prompt) => [
			'exec',
			'--skip-git-repo-check',
			'--dangerously-bypass-approvals-and-sandbox',
			'--json',
			prompt
		],
		env: () => ({}),
		config: (model, effort) => `model = "${model}"
model_reasoning_effort = "${effort}"
check_for_update_on_startup = false

[agents]
default_subagent_model = "${model}"
default_subagent_reasoning_effort = "${effort}"

[features]
apps = false
computer_use = false
`
	}
};

const iso = (ms: number) => new Date(ms).toISOString();

const run = Effect.fn('run')(function* (runId: string, model: ModelId, promptFile?: string) {
	const command = MODEL_CLI[model];
	const cli = CLIS[command];
	const cliModel = CLI_MODEL[model];

	const { prompt, effort, provenance } = yield* renderPrompt(runId, cli.harness, model, promptFile);

	const fs = yield* FileSystem.FileSystem;
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const resultDir = `${HOME}/pcbbench-results/${runId}`;

	// Saved sessions also hold Claude Code's memory of the work folder.
	for (const dir of [WORK_DIR, resultDir, cli.sessions]) {
		yield* fs.makeDirectory(dir, { recursive: true });

		if ((yield* fs.readDirectory(dir)).length > 0)
			return yield* new CliError({ message: `${dir} is not empty` });
	}

	// Without API keys or gateway settings, the CLI can only use its own login.
	const inherited = Object.fromEntries(
		Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|CLAUDE|OPENAI_|CODEX_)/.test(k))
	);

	const options = {
		cwd: WORK_DIR,
		stdin: 'ignore',
		env: {
			...inherited,
			PATH: `${HOME}/.local/bin:${inherited.PATH ?? '/usr/bin:/bin'}`,
			...cli.env(cliModel, effort)
		}
	} as const;

	const signedIn = yield* spawner.exitCode(
		ChildProcess.make(command, cli.loginStatus, { ...options, stdout: 'ignore', stderr: 'ignore' })
	);

	if (signedIn !== 0) return yield* new CliError({ message: `sign in with \`${cli.login}\`` });

	if (cli.config)
		yield* fs.writeFileString(`${HOME}/.codex/config.toml`, cli.config(cliModel, effort));

	yield* fs.writeFileString(`${resultDir}/prompt.md`, prompt);

	const flushRecording = yield* startRecorder({
		workDir: WORK_DIR,
		resultDir,
		python: KICAD_PYTHON
	});

	const started = yield* Clock.currentTimeMillis;

	const exitCode = yield* Effect.gen(function* () {
		const child = yield* spawner.spawn(
			ChildProcess.make(command, cli.args(cliModel, effort, prompt), {
				...options,
				forceKillAfter: '30 seconds'
			})
		);

		// Not .jsonl, because usage is counted from every .jsonl in the results.
		yield* Effect.all(
			[
				child.stdout.pipe(Stream.run(fs.sink(`${resultDir}/stdout.log`))),
				child.stderr.pipe(Stream.run(fs.sink(`${resultDir}/stderr.log`)))
			],
			{ concurrency: 'unbounded' }
		);

		return yield* child.exitCode;
	}).pipe(Effect.scoped, Effect.timeoutOption(`${WALL_CLOCK_LIMIT_HOURS} hours`));

	const ended = yield* Clock.currentTimeMillis;

	yield* flushRecording;
	yield* fs.copy(cli.sessions, `${resultDir}/${cli.savedSessions}`);

	const status = Option.match(exitCode, {
		onNone: () => 'timeout',
		onSome: (code) => (code === 0 ? 'done' : `exit ${code}`)
	});

	const summary = {
		runId,
		harness: cli.harness,
		model,
		reasoning: effort,
		...provenance,
		workDir: WORK_DIR,
		status,
		startedAt: iso(started),
		endedAt: iso(ended),
		minutes: minutesBetween(started, ended)
	};

	yield* fs.writeFileString(
		`${resultDir}/summary.json`,
		`${JSON.stringify(summary, null, '\t')}\n`
	);
	yield* Console.log(JSON.stringify(summary));

	if (status !== 'done') return yield* new CliError({ message: `${runId} ended with ${status}` });
}, Effect.scoped);

Command.make(
	'cli',
	{
		runId: Argument.String('run-id'),
		model: Argument.Literals('model', MODELS),
		promptFile: Argument.String('smoke-test-prompt-file').pipe(Argument.optional)
	},
	({ runId, model, promptFile }) => run(runId, model, Option.getOrUndefined(promptFile))
).pipe(Command.run({ version: '0.0.0' }), Effect.provide(BunServices.layer), BunRuntime.runMain);
