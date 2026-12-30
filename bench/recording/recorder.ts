import { Cause, Clock, type Duration, Effect, FileSystem, Schedule } from 'effect';
import { ChildProcess } from 'effect/process';
import { exec, run } from '../command.ts';

// Snapshots go into a bare repo in the results folder, so the agent never sees them.
// `disk` holds the work folder as saved; `live` holds copies of what KiCad has open, saved or not.
export const RECORDING_REPO = 'recording.git';

export type Source = 'disk' | 'live';

// Sprocket's agents start a KiCad server per script, and many last only a few seconds.
const EVERY: Record<Source, Duration.Input> = { disk: '3 seconds', live: '1 second' };

export const gitCommand = (
	gitDir: string,
	args: string[],
	{ cwd, env }: { cwd?: string; env?: Record<string, string> } = {}
) =>
	ChildProcess.make('git', args, {
		cwd,
		stdin: 'ignore',
		env: { GIT_DIR: gitDir, ...env },
		extendEnv: true
	});

// Downloads and environments agents leave in their folder would only bloat the recording.
const IGNORED = [
	'node_modules/',
	'.venv/',
	'__pycache__/',
	'*-backups/',
	'*.whl',
	'*.lck',
	'*.pdf',
	'*.zip',
	'*.step',
	'*.stp',
	'*.wrl'
];

type Recorder = {
	workDir: string;
	resultDir: string;
	// A Python with kicad-python installed.
	python: string;
};

export const startRecorder = Effect.fn('startRecorder')(function* ({
	workDir,
	resultDir,
	python
}: Recorder) {
	const fs = yield* FileSystem.FileSystem;
	const gitDir = `${resultDir}/${RECORDING_REPO}`;
	const liveDir = `${resultDir}/live`;

	const git = (tree: string, source: Source, args: string[]) =>
		run(
			gitCommand(gitDir, args, {
				cwd: tree,
				env: {
					GIT_WORK_TREE: tree,
					GIT_INDEX_FILE: `${gitDir}/index-${source}`,
					GIT_AUTHOR_NAME: 'pcbbench',
					GIT_AUTHOR_EMAIL: 'pcbbench@localhost',
					GIT_COMMITTER_NAME: 'pcbbench',
					GIT_COMMITTER_EMAIL: 'pcbbench@localhost'
				}
			})
		).pipe(Effect.map((out) => out.trim()));

	if (!(yield* fs.exists(gitDir))) {
		yield* run(ChildProcess.make('git', ['init', '--bare', '-q', gitDir], { stdin: 'ignore' }));
		yield* fs.writeFileString(`${gitDir}/info/exclude`, `${IGNORED.join('\n')}\n`);
	}

	// The commit message carries the time in milliseconds; git's own dates have whole seconds.
	const commit = Effect.fnUntraced(function* (source: Source, tree: string) {
		const ref = `refs/heads/${source}`;
		yield* git(tree, source, ['add', '-A', '.']);
		const treeId = yield* git(tree, source, ['write-tree']);

		const resolve = (rev: string) =>
			exec(gitCommand(gitDir, ['rev-parse', '-q', '--verify', rev])).pipe(
				Effect.map(({ stdout }) => stdout.trim())
			);

		const parent = yield* resolve(ref);

		if (parent && (yield* resolve(`${ref}^{tree}`)) === treeId) return;
		const at = new Date(yield* Clock.currentTimeMillis).toISOString();
		const parentArgs = parent ? ['-p', parent] : [];
		const id = yield* git(tree, source, ['commit-tree', treeId, ...parentArgs, '-m', at]);
		yield* git(tree, source, ['update-ref', ref, id]);
	});

	const snapshotLive = Effect.gen(function* () {
		const saved = yield* run(
			ChildProcess.make(python, ['-I', `${import.meta.dir}/live-snapshot.py`, liveDir], {
				stdin: 'ignore'
			})
		).pipe(Effect.timeout('60 seconds'));

		if (Number(saved.trim()) > 0) yield* commit('live', liveDir);
	});

	// A failed snapshot is logged and the next one tries again, so recording never stops a run.
	const safely = <E, R>(source: Source, snapshot: Effect.Effect<void, E, R>) =>
		snapshot.pipe(
			Effect.catchCause((cause) =>
				fs
					.writeFileString(
						`${resultDir}/recorder.log`,
						`${new Date().toISOString()} ${source}: ${Cause.pretty(cause)}\n`,
						{ flag: 'a' }
					)
					.pipe(Effect.ignore)
			)
		);

	const disk = safely('disk', commit('disk', workDir));
	const live = safely('live', snapshotLive);

	yield* disk.pipe(Effect.repeat(Schedule.spaced(EVERY.disk)), Effect.forkScoped);
	yield* live.pipe(Effect.repeat(Schedule.spaced(EVERY.live)), Effect.forkScoped);

	// Called once the agent stops, to catch the last edits.
	return Effect.all([disk, live], { discard: true });
});
