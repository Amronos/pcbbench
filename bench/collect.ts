import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, FileSystem, Option, Schema } from 'effect';
import type { PlatformError } from 'effect/PlatformError';
import { Argument, Command } from 'effect/cli';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { runDirectory } from './board.ts';
import { run as runCommand, type CommandError } from './command.ts';
import {
	claudeCodeTranscript,
	codexTranscript,
	sprocketTranscript,
	writeRecording,
	type TranscriptEvent
} from './recording/timeline.ts';
import {
	BACKPLANE_CLI,
	kicadFullVersion,
	LIST_PRICES,
	minutesBetween,
	parseVersions,
	resultIdentity,
	runArgument,
	WORK_FOLDER,
	type Run
} from './runs.ts';
import { claudeCodeRetryMs, claudeCodeUsage, codexUsage, type PricedUsage } from './usage.ts';

// GitHub rejects files over 100 MB; agents sometimes leave large downloads in their folder.
const MAX_FILE_SIZE = '50M';
const SSH_OPTIONS = ['-o', 'BatchMode=yes'];
const LEGACY_FOLDER = 'pcbbench-run';
const WorkFolder = Schema.Literals([WORK_FOLDER, LEGACY_FOLDER]);

const CREDENTIALS =
	'gh[opsu]_[A-Za-z0-9]{30,}|\\bsk-[A-Za-z0-9_-]{30,}|AKIA[0-9A-Z]{16}|\\bnt_(live|test)_[A-Za-z0-9_]{20,}';

class CollectError extends Schema.TaggedError<CollectError>()('CollectError', {
	message: Schema.String
}) {}

type Timing = {
	workDir: string;
	startedAt: string;
	finishedAt: string;
	minutes: number;
	endedBy: string;
	promptSha256: string;
};

type Shell = (
	script: string
) => Effect.Effect<string, CommandError | PlatformError, ChildProcessSpawner.ChildProcessSpawner>;

type Read<A> = Effect.Effect<
	A,
	CommandError | PlatformError | Schema.SchemaError,
	FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>;

type CollectedHarness = {
	logs: (runId: string, source: string) => [from: string, local: string][];
	timing: (logsDir: string, run: Run) => Read<Timing>;
	// Null when the harness keeps usage out of reach, so it is added to metrics.json by hand.
	usage: (logsDir: string, run: Run) => Read<PricedUsage | null>;
	// Linux boxes are asked directly; the Codex driver records the Mac's versions when the run starts.
	versions: (logsDir: string, shell: Shell) => Read<Record<string, string>>;
	// The folder holding the driver's results, including the KiCad recording.
	results: string;
	// Return null to skip writing transcript.jsonl.
	transcript: (logsDir: string, run: Run) => Read<TranscriptEvent[] | null>;
};

const readJson = <S extends Schema.ConstraintDecoder<unknown>>(path: string, schema: S) =>
	FileSystem.FileSystem.pipe(
		Effect.flatMap((fs) => fs.readFileString(path)),
		Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(schema)))
	);

const readJsonOr = <S extends Schema.ConstraintDecoder<unknown>>(
	path: string,
	schema: S,
	missing: S['Type']
) =>
	FileSystem.FileSystem.pipe(
		Effect.flatMap((fs) => fs.exists(path)),
		Effect.flatMap((exists) => (exists ? readJson(path, schema) : Effect.succeed(missing)))
	);

// Older Backplane and Codex results didn't record the working directory.
const WorkDir = Schema.NonEmptyString.pipe(
	Schema.withDecodingDefaultKey(Effect.succeed(LEGACY_FOLDER))
);

const CodexResult = Schema.Struct({
	workDir: WorkDir,
	startedAt: Schema.String,
	finishedAt: Schema.String,
	outcome: Schema.String,
	versions: Schema.Record(Schema.String, Schema.String)
});

const BackplaneSummary = Schema.Struct({
	workDir: WorkDir,
	startedAt: Schema.String,
	endedAt: Schema.String,
	minutes: Schema.Number,
	status: Schema.String
});

const SprocketResult = Schema.Struct({
	workDir: Schema.NonEmptyString,
	threadId: Schema.optional(Schema.NonEmptyString),
	startedAt: Schema.String,
	finishedAt: Schema.String,
	activeMinutes: Schema.optional(Schema.Number),
	exitCode: Schema.Number
});

const results = (runId: string, source: string) => `${source}pcbbench-results/${runId}/`;

const HARNESSES: Record<Run['harness'], CollectedHarness> = {
	'codex-desktop': {
		logs: (runId, source) => [[results(runId, source), 'codex-desktop']],
		results: 'codex-desktop',
		transcript: () => Effect.succeed(null),
		timing: (logsDir, run) =>
			readJson(
				`${logsDir}/codex-desktop/result.json`,
				resultIdentity(run, CodexResult.fields)
			).pipe(
				Effect.map((result) => ({
					workDir: result.workDir,
					promptSha256: result.promptSha256,
					startedAt: result.startedAt,
					finishedAt: result.finishedAt,
					minutes: minutesBetween(Date.parse(result.startedAt), Date.parse(result.finishedAt)),
					endedBy: result.outcome === 'task_complete' ? 'done' : result.outcome
				}))
			),
		usage: (logsDir, run) => codexUsage(logsDir, LIST_PRICES[run.model]),
		versions: (logsDir) =>
			readJson(`${logsDir}/codex-desktop/result.json`, CodexResult).pipe(
				Effect.map((result) => result.versions)
			)
	},
	backplane: {
		logs: (runId, source) => [[results(runId, source), 'backplane']],
		results: 'backplane',
		transcript: (logsDir, run) =>
			BACKPLANE_CLI[run.model] === 'claude'
				? claudeCodeTranscript(`${logsDir}/backplane/claude-projects`)
				: codexTranscript(`${logsDir}/backplane/codex-sessions`),
		timing: (logsDir, run) =>
			Effect.all([
				readJson(`${logsDir}/backplane/summary.json`, resultIdentity(run, BackplaneSummary.fields)),
				BACKPLANE_CLI[run.model] === 'claude'
					? claudeCodeRetryMs(`${logsDir}/backplane/claude-projects`)
					: Effect.succeed(0)
			]).pipe(
				Effect.map(([summary, retryMs]) => ({
					workDir: summary.workDir,
					promptSha256: summary.promptSha256,
					startedAt: summary.startedAt,
					finishedAt: summary.endedAt,
					minutes: minutesBetween(
						Date.parse(summary.startedAt) + retryMs,
						Date.parse(summary.endedAt)
					),
					endedBy: summary.status
				}))
			),
		usage: (logsDir, run) =>
			(BACKPLANE_CLI[run.model] === 'claude' ? claudeCodeUsage : codexUsage)(
				logsDir,
				LIST_PRICES[run.model]
			),
		versions: (_, shell) =>
			shell(`echo "backplane=$(~/.local/share/backplane/builds/*/backplane-hub --version)"
echo "claudeCode=$(~/.local/bin/claude --version)"
echo "codex=$(codex --version)"
kicad=$(ls -d ~/.local/share/backplane/kicad/*/ | head -1)
echo "kicad=$(basename $kicad) ($(cat $kicad/SOURCE_COMMIT))"`).pipe(Effect.map(parseVersions))
	},
	sprocket: {
		logs: (runId, source) => [
			[results(runId, source), 'sprocket'],
			[`${source}.sprocket/transcripts/`, 'sprocket-transcripts']
		],
		results: 'sprocket',
		transcript: (logsDir, run) =>
			readJson(`${logsDir}/sprocket/result.json`, resultIdentity(run, SprocketResult.fields)).pipe(
				Effect.flatMap(({ threadId }) =>
					sprocketTranscript(`${logsDir}/sprocket-transcripts`, threadId)
				)
			),
		timing: (logsDir, run) =>
			readJson(`${logsDir}/sprocket/result.json`, resultIdentity(run, SprocketResult.fields)).pipe(
				Effect.map((result) => ({
					workDir: result.workDir,
					promptSha256: result.promptSha256,
					startedAt: result.startedAt,
					finishedAt: result.finishedAt,
					// Runs resumed after server errors record only the time a turn was running.
					minutes:
						result.activeMinutes ??
						minutesBetween(Date.parse(result.startedAt), Date.parse(result.finishedAt)),
					endedBy: result.exitCode === 0 ? 'done' : `exit ${result.exitCode}`
				}))
			),
		// Sprocket keeps token usage and cost in its cloud, shown on the thread in the web UI.
		usage: () => Effect.succeed(null),
		versions: (_, shell) =>
			shell(`echo "sprocket=$(sprocket --version)"
echo "kicadConnector=$(ls ~/.sprocket/connectors/kicad | grep '^v')"
echo "kicad=${kicadFullVersion('~/.sprocket/connectors/kicad/v*/bin/kicad-cli')}"`).pipe(
				Effect.map(parseVersions)
			)
	}
};

// Without a host, the run happened on this machine.
const machine = (host: Option.Option<string>) =>
	Option.match(host, {
		onNone: () => ({
			source: `${homedir()}/`,
			shell: (script: string) =>
				runCommand(ChildProcess.make(script, { cwd: homedir(), shell: true }))
		}),
		onSome: (host) => ({
			source: `${host}:`,
			shell: (script: string) =>
				runCommand(ChildProcess.make('ssh', [...SSH_OPTIONS, host, script], { stdin: 'ignore' }))
		})
	});

const rsync = (args: ReadonlyArray<string>) =>
	runCommand(
		ChildProcess.make('rsync', ['-a', ...args], {
			stdin: 'ignore',
			stdout: 'inherit',
			stderr: 'inherit'
		})
	);

const FinalFiles = Schema.Struct({
	board: Schema.optional(Schema.NullOr(Schema.String)),
	bom: Schema.optional(Schema.NullOr(Schema.String)),
	placement: Schema.optional(Schema.NullOr(Schema.String)),
	fabZip: Schema.optional(Schema.NullOr(Schema.String))
});

const collect = Effect.fn('collect')(function* (run: Run, host: Option.Option<string>) {
	const fs = yield* FileSystem.FileSystem;
	const harness = HARNESSES[run.harness];
	const { source, shell } = machine(host);
	const runDir = runDirectory(run.id);

	// Logs hold account ids and transcripts, so they stay on this machine and out of the public repo.
	const logsDir = `${import.meta.dir}/.state/logs/${run.id}`;
	const ssh = ['ssh', ...SSH_OPTIONS].join(' ');

	yield* fs.makeDirectory(logsDir, { recursive: true });

	for (const [from, local] of harness.logs(run.id, source)) {
		// Stale sessions from a discarded attempt would count toward both usage and the transcript.
		yield* rsync(['--delete', '-e', ssh, from, `${logsDir}/${local}`]);
	}

	const { workDir, promptSha256, ...timing } = yield* harness.timing(logsDir, run);
	const folder = yield* Schema.decodeUnknownEffect(WorkFolder)(basename(workDir));
	const previous = yield* readJsonOr(`${runDir}/metrics.json`, Schema.JsonObject, {});

	if (previous.startedAt && previous.startedAt !== timing.startedAt)
		return yield* new CollectError({
			message: `${run.id} already has a different start time. Register a new attempt.`
		});

	yield* fs.makeDirectory(runDir, { recursive: true });

	// Agents clone reference repos into their folder; a nested .git would become a gitlink here.
	yield* rsync([
		'--delete',
		'--delete-excluded',
		`--max-size=${MAX_FILE_SIZE}`,
		'--exclude=.git',
		'--exclude=.venv',
		'--exclude=node_modules',
		'--exclude=__pycache__',
		'-e',
		ssh,
		`${source}${folder}/`,
		`${runDir}/output/`
	]);

	const skipped = yield* shell(`find ${folder} -type f -size +${MAX_FILE_SIZE}`);
	const usage = yield* harness.usage(logsDir, run);

	yield* writeRecording(
		`${logsDir}/${harness.results}`,
		`${runDir}/recording`,
		yield* harness.transcript(logsDir, run)
	);

	const collected = {
		...timing,
		tokens: usage?.tokens ?? previous.tokens ?? null,
		costUsd: usage?.costUsd ?? previous.costUsd ?? null,
		costSource: usage ? 'Token usage at API list prices' : 'Sprocket thread usage in the web UI',
		boardCost: previous.boardCost ?? null
	};

	// Fields added later by hand or by price.ts (fixes, costByModel) survive a re-collect.
	const metrics = { ...collected, ...previous, ...collected };

	// These are set by hand once the run's final files are known.
	const {
		board = null,
		bom = null,
		placement = null,
		fabZip = null
	} = yield* readJsonOr(`${runDir}/info.json`, FinalFiles, {});

	const info = {
		runId: run.id,
		harness: run.harness,
		model: run.model,
		reasoning: run.effort,
		attempt: run.attempt,
		promptSha256,
		machine: run.machine,
		versions: yield* harness.versions(logsDir, shell),
		skippedLargeFiles: skipped.split('\n').filter(Boolean),
		board,
		bom,
		placement,
		fabZip
	};

	for (const [name, data] of [
		['metrics', metrics],
		['info', info]
	] as const) {
		yield* fs.writeFileString(`${runDir}/${name}.json`, `${JSON.stringify(data, null, '\t')}\n`);
		yield* Console.log(JSON.stringify(data, null, '\t'));
	}

	// The repo is public, so stop before anything that looks like a credential gets committed.
	const leaks = yield* (yield* ChildProcessSpawner.ChildProcessSpawner).string(
		ChildProcess.make('grep', ['-rlE', CREDENTIALS, runDir], { stdin: 'ignore', stderr: 'inherit' })
	);

	if (leaks.trim())
		return yield* new CollectError({ message: `Possible credentials in:\n${leaks}` });
});

Command.make(
	'collect',
	{
		run: runArgument,
		host: Argument.String('user@host').pipe(Argument.optional)
	},
	({ run, host }) => collect(run, host)
).pipe(Command.run({ version: '0.0.0' }), Effect.provide(BunServices.layer), BunRuntime.runMain);
