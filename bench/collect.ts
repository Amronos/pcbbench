import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, FileSystem, Option, Schema } from 'effect';
import { Argument, Command } from 'effect/cli';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { runDirectory } from './board.ts';
import { run as runCommand } from './command.ts';
import {
	claudeCodeTranscript,
	codexTranscript,
	sprocketTranscript,
	writeRecording
} from './recording/timeline.ts';
import {
	CLI_SESSIONS,
	MODEL_CLI,
	kicadFullVersion,
	LIST_PRICES,
	minutesBetween,
	parseVersions,
	resultIdentity,
	runArgument,
	WORK_FOLDER,
	type Run
} from './runs.ts';
import { claudeCodeResultUsage, claudeCodeRetryMs, claudeCodeUsage, codexUsage } from './usage.ts';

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

// Older Backplane results didn't record the working directory.
const WorkDir = Schema.NonEmptyString.pipe(
	Schema.withDecodingDefaultKey(Effect.succeed(LEGACY_FOLDER))
);

const CliSummary = Schema.Struct({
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

const readLogs = Effect.fn('readLogs')(function* (logsDir: string, run: Run) {
	const results = `${logsDir}/${run.harness}`;

	if (run.harness === 'sprocket') {
		const result = yield* readJson(
			`${results}/result.json`,
			resultIdentity(run, SprocketResult.fields)
		);

		return {
			workDir: result.workDir,
			promptSha256: result.promptSha256,
			startedAt: result.startedAt,
			finishedAt: result.finishedAt,
			// Resumed runs exclude the time between turns.
			minutes:
				result.activeMinutes ??
				minutesBetween(Date.parse(result.startedAt), Date.parse(result.finishedAt)),
			endedBy: result.exitCode === 0 ? 'done' : `exit ${result.exitCode}`,
			// Sprocket usage is entered by hand from the thread in the web UI.
			usage: null,
			transcript: yield* sprocketTranscript(`${logsDir}/sprocket-transcripts`, result.threadId)
		};
	}

	const summary = yield* readJson(
		`${results}/summary.json`,
		resultIdentity(run, CliSummary.fields)
	);

	const cli = MODEL_CLI[run.model];
	const sessions = `${results}/${CLI_SESSIONS[cli].saved}`;
	const retryMs = cli === 'claude' ? yield* claudeCodeRetryMs(sessions) : 0;
	const claudeUsage = run.harness === 'claude-code' ? claudeCodeResultUsage : claudeCodeUsage;
	const usage = cli === 'claude' ? claudeUsage : codexUsage;
	const transcript = cli === 'claude' ? claudeCodeTranscript : codexTranscript;

	return {
		workDir: summary.workDir,
		promptSha256: summary.promptSha256,
		startedAt: summary.startedAt,
		finishedAt: summary.endedAt,
		minutes: minutesBetween(Date.parse(summary.startedAt) + retryMs, Date.parse(summary.endedAt)),
		endedBy: summary.status,
		usage: yield* usage(results, LIST_PRICES[run.model]),
		transcript: yield* transcript(sessions)
	};
});

const claudeVersion = 'echo "claudeCode=$(~/.local/bin/claude --version)"';
const codexVersion = 'echo "codex=$(codex --version)"';
const kicadVersion = `echo "kicad=${kicadFullVersion('kicad-cli')}"`;

const VERSION_SCRIPTS: Record<Run['harness'], string> = {
	'claude-code': `${claudeVersion}\n${kicadVersion}`,
	codex: `${codexVersion}\n${kicadVersion}`,
	backplane: `echo "backplane=$(~/.local/share/backplane/builds/*/backplane-hub --version)"
${claudeVersion}
${codexVersion}
kicad=$(ls -d ~/.local/share/backplane/kicad/*/ | head -1)
echo "kicad=$(basename $kicad) ($(cat $kicad/SOURCE_COMMIT))"`,
	sprocket: `echo "sprocket=$(sprocket --version)"
echo "kicadConnector=$(ls ~/.sprocket/connectors/kicad | grep '^v')"
echo "kicad=${kicadFullVersion('~/.sprocket/connectors/kicad/v*/bin/kicad-cli')}"`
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
	placement: Schema.optional(
		Schema.NullOr(Schema.Union([Schema.String, Schema.NonEmptyArray(Schema.String)]))
	),
	fabZip: Schema.optional(Schema.NullOr(Schema.String))
});

const collect = Effect.fn('collect')(function* (run: Run, host: Option.Option<string>) {
	const fs = yield* FileSystem.FileSystem;
	const { source, shell } = machine(host);
	const runDir = runDirectory(run.id);

	// Logs hold account ids and transcripts, so they stay on this machine and out of the public repo.
	const logsDir = `${import.meta.dir}/.state/logs/${run.id}`;
	const ssh = ['ssh', ...SSH_OPTIONS].join(' ');

	yield* fs.makeDirectory(logsDir, { recursive: true });

	// Stale sessions from a discarded attempt would count toward both usage and the transcript.
	const results = `${logsDir}/${run.harness}`;

	yield* rsync(['--delete', '-e', ssh, `${source}pcbbench-results/${run.id}/`, results]);

	if (run.harness === 'sprocket')
		yield* rsync([
			'--delete',
			'-e',
			ssh,
			`${source}.sprocket/transcripts/`,
			`${logsDir}/sprocket-transcripts`
		]);

	const { workDir, promptSha256, usage, transcript, ...timing } = yield* readLogs(logsDir, run);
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

	yield* writeRecording(results, `${runDir}/recording`, transcript);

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
		versions: parseVersions(yield* shell(VERSION_SCRIPTS[run.harness])),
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
