import { Effect, FileSystem, Schema } from 'effect';
import { ChildProcess } from 'effect/process';
import { dirname, join, resolve, sep } from 'node:path';
import { exec, run } from '../command.ts';
import { Measurements, verify } from '../high-speed/verify.ts';
import { ReviewJson } from '../judge/review.ts';
import { qualify } from '../tasks/rp2350-devboard/qualification.ts';
import { tasks } from './catalog.ts';

const root = resolve(import.meta.dir, '../..');
const layout = join(root, 'tools/layout/layout.py');
const revision = join(root, 'tools/revision/preserve.py');

// A partial clone must not fetch missing baseline objects during git archive.
const revisionCommand = (args: string[]) =>
	ChildProcess.make('python3', ['-I', '-B', ...args], {
		env: { GIT_NO_LAZY_FETCH: '1' },
		extendEnv: true
	});

class SuiteError extends Schema.TaggedError<SuiteError>()('SuiteError', {
	message: Schema.String
}) {}

export const findTask = Effect.fn('findTask')(function* (id: string) {
	const task = tasks.find((item) => item.id === id);

	if (!task) return yield* new SuiteError({ message: `Unknown task: ${id}. See suite list.` });

	return task;
});

type Workspace = { id: string; directory: string; checkout?: string | undefined };

const workspace = Effect.fn('workspace')(function* ({ id, directory, checkout }: Workspace) {
	const task = yield* findTask(id);

	if (task.mode === 'Layout') {
		if (!checkout)
			return yield* new SuiteError({
				message: `${id} requires --checkout pointing to the pinned layout kit repository`
			});

		return { task, directory: resolve(directory), kit: resolve(checkout) };
	}

	if (checkout)
		return yield* new SuiteError({ message: '--checkout only applies to buck and iox32' });

	return { task, directory: resolve(directory), kit: undefined };
});

export const prepare = Effect.fn('prepare')(function* (
	options: Workspace & { model?: string | undefined; effort?: string | undefined }
) {
	const fs = yield* FileSystem.FileSystem;
	const { task, directory, kit } = yield* workspace(options);
	const parent = yield* fs.realPath(dirname(directory));

	if (parent === root || parent.startsWith(root + sep)) {
		return yield* new SuiteError({ message: 'Choose a new workspace outside the repository.' });
	}

	if (yield* fs.exists(directory))
		return yield* new SuiteError({ message: `Destination already exists: ${directory}` });

	const template = yield* Schema.decodeUnknownEffect(Schema.NonEmptyString)(
		yield* fs.readFileString(join(root, task.prompt))
	);

	let prompt = template;

	if (task.id === 'rp2350-devboard') {
		if (!options.model)
			return yield* new SuiteError({ message: 'Supply --model to render the RP2350 prompt.' });
		const { model, effort = 'medium' } = options;
		prompt = template.replaceAll('{{MODEL}}', () => model).replaceAll('{{EFFORT}}', effort);
	} else if (options.model || options.effort) {
		return yield* new SuiteError({ message: '--model and --effort only apply to rp2350-devboard' });
	}

	if (kit)
		yield* run(ChildProcess.make('python3', ['-B', layout, 'prepare', task.id, kit, directory]));
	else if (task.id === 'regulator-revision')
		yield* run(revisionCommand([revision, 'stage', directory]));
	else yield* fs.makeDirectory(directory);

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
		}),
		review: Schema.optionalKey(
			Schema.Struct({ judge: Schema.String.check(Schema.isPattern(/^[\w.-]+$/)) })
		)
	})
);

const qualification = Effect.fn('qualification')(function* (directory: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = join(directory, 'metrics.json');

	if (!(yield* fs.exists(path)))
		return {
			status: 'unverified',
			reason: 'Supply a run directory with saved metrics.json and review findings.'
		} as const;

	const metrics = yield* Schema.decodeUnknownEffect(Metrics)(yield* fs.readFileString(path));
	const file = metrics.review && join(directory, 'review', `${metrics.review.judge}.json`);

	const findings =
		file && (yield* fs.exists(file))
			? yield* Schema.decodeUnknownEffect(ReviewJson)(yield* fs.readFileString(file))
			: undefined;

	const result = qualify(metrics, findings ?? []);

	const status =
		result.status === 'blocked'
			? 'failed'
			: !findings || result.status === 'unknown'
				? 'unverified'
				: 'passed';

	return {
		status,
		checks: { ...result.checks, review: findings ? result.checks.review : 'unknown' },
		judge: metrics.review?.judge
	} as const;
});

const LayoutReport = Schema.fromJsonString(
	Schema.Struct({
		task: Schema.String,
		passed: Schema.Boolean,
		revision: Schema.String,
		kit_sha256: Schema.String,
		board_sha256: Schema.String,
		fixed_input_issues: strings,
		kicad: Schema.String,
		violations: Schema.Record(Schema.String, count),
		unconnected: count,
		parity: count,
		vias: count,
		tracks: count
	})
);

export const layoutResult = Effect.fn('layoutResult')(function* (
	id: string,
	stdout: string,
	stderr: string,
	exitCode: number
) {
	if (exitCode !== 0 && exitCode !== 1)
		return yield* new SuiteError({ message: `Layout checker exited with ${exitCode}: ${stderr}` });

	const report = yield* Schema.decodeUnknownEffect(LayoutReport)(stdout).pipe(
		Effect.mapError(
			(error) => new SuiteError({ message: `Invalid layout report: ${error.message} ${stderr}` })
		)
	);

	if (report.task !== id || report.passed !== (exitCode === 0))
		return yield* new SuiteError({ message: 'Layout report disagrees with task or exit code' });

	return { status: report.passed ? 'passed' : 'failed', report } as const;
});

// preserve.py exits 1 for both violations and Python exceptions. Read the findings directly.
const preservation = `
import json, runpy, sys
from pathlib import Path
check = runpy.run_path(sys.argv[1])['check']
print(json.dumps(check(Path(sys.argv[2]))))
`;

export const check = Effect.fn('check')(function* (
	options: Workspace & { measurements?: string | undefined }
) {
	const { task, directory, kit } = yield* workspace(options);
	const fs = yield* FileSystem.FileSystem;

	if ((yield* fs.stat(directory)).type !== 'Directory')
		return yield* new SuiteError({ message: `Expected a directory: ${directory}` });

	if (options.measurements !== undefined) {
		if (task.id !== 'usb-nvme' && task.id !== 'pd-hub')
			return yield* new SuiteError({ message: '--measurements requires usb-nvme or pd-hub' });

		const report = yield* Schema.decodeEffect(Schema.fromJsonString(Measurements))(
			yield* fs.readFileString(options.measurements)
		);

		const measurements = verify(task.id, report);

		return {
			status: measurements.pass ? 'unverified' : 'failed',
			measurements,
			reason: task.acceptance,
			guide: task.guide
		} as const;
	}

	if (kit) {
		const board = join(directory, `${task.id}.kicad_pcb`);

		const { stdout, stderr, exitCode } = yield* exec(
			ChildProcess.make('python3', ['-B', layout, 'check', task.id, kit, board])
		);

		return yield* layoutResult(task.id, stdout, stderr, exitCode);
	}

	if (task.id === 'rp2350-devboard') return yield* qualification(directory);

	if (task.id === 'regulator-revision') {
		const output = yield* run(revisionCommand(['-c', preservation, revision, directory]));

		const violations = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(strings))(output);

		return {
			status: violations.length ? 'failed' : 'unverified',
			preservation: violations.length ? 'failed' : 'passed',
			violations,
			reason: task.acceptance
		} as const;
	}

	return { status: 'unverified', reason: task.acceptance, guide: task.guide } as const;
});
