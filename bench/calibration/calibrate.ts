import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Effect, FileSystem, Layer, Schema } from 'effect';
import { Argument, Command } from 'effect/cli';
import { FetchHttpClient } from 'effect/http';
import { ChildProcess } from 'effect/process';
import { parseBoard } from '../board.ts';
import { drcErrors, noShorts } from '../checks.ts';
import { round } from '../geometry.ts';
import { run } from '../command.ts';
import { DEFECTS, injectDefects, outcome, TEXT_DEFECTS } from './defects.ts';
import { flooredDrc, type DrcSummary } from './drc.ts';
import { FATAL } from './evaluate.ts';
import { fetchReference, REFERENCES, referencePaths, type Reference } from './references.ts';

const RESULTS = `${import.meta.dir}/results.json`;

const drcShare = (drc: DrcSummary, check: string) =>
	check === FATAL.shorts
		? Number(noShorts(drc).status !== 'failed')
		: round(drcErrors(drc).share, 3);

class CalibrationError extends Schema.TaggedError<CalibrationError>()('CalibrationError', {
	message: Schema.String
}) {}

export const calibrateReference = Effect.fn('calibrateReference')(function* (
	reference: Reference,
	kicadCli: string
) {
	const fs = yield* FileSystem.FileSystem;
	const paths = referencePaths(reference);
	const board = parseBoard(yield* fs.readFileString(paths.board));
	const drc = yield* flooredDrc(paths, kicadCli);

	const drcDefects = yield* Effect.forEach(TEXT_DEFECTS, (defect) =>
		flooredDrc(paths, kicadCli, (pcb) => defect.edit(pcb, board)).pipe(
			Effect.map((broken) => {
				const before = drcShare(drc, defect.check);
				const after = drcShare(broken, defect.check);

				return {
					id: defect.id,
					description: defect.description,
					check: defect.check,
					before,
					after,
					errorsByType: broken.byType,
					shorts: broken.shorts,
					outcome: outcome(defect.expect, before, after)
				};
			})
		)
	);

	const injected = yield* injectDefects({ board, reference }, drc);
	const failures: string[] = [];

	if (drc.errors) failures.push(`${drc.errors} published DRC errors`);

	for (const label of Object.values(FATAL)) {
		const status = injected.before.fatal[label]?.status;

		if (status !== 'passed') failures.push(`${label}: ${status ?? 'missing'}`);
	}

	const outcomes = new Map(
		[...drcDefects, ...injected.defects].map((row) => [row.id, row.outcome])
	);

	for (const { id, expect } of [...TEXT_DEFECTS, ...DEFECTS]) {
		const expected = expect === 'unchanged' ? 'held' : 'detected';
		const actual = outcomes.get(id);

		if (actual !== expected) failures.push(`${id}: ${actual ?? 'missing'}, expected ${expected}`);
	}

	if (failures.length)
		return yield* new CalibrationError({ message: `${reference.id}: ${failures.join('; ')}` });

	return {
		id: reference.id,
		title: reference.title,
		publisher: reference.publisher,
		revision: reference.revision,
		license: reference.license,
		page: reference.page,
		files: reference.files,
		drc: { published: drc, defects: drcDefects },
		published: injected.before,
		defects: injected.defects
	};
});

const calibrate = Effect.fn('calibrate')(function* ({ kicadCli }: { readonly kicadCli: string }) {
	const kicad = (yield* run(ChildProcess.make`${kicadCli} version`)).trim();

	const references = yield* Effect.forEach(REFERENCES, (reference) =>
		fetchReference(reference, kicadCli).pipe(
			Effect.andThen(calibrateReference(reference, kicadCli))
		)
	);

	const fs = yield* FileSystem.FileSystem;
	yield* fs.writeFileString(RESULTS, `${JSON.stringify({ kicad, references }, null, '\t')}\n`);

	for (const reference of references) {
		const rows = [...reference.drc.defects, ...reference.defects].map(
			(row) => `  ${row.outcome.padEnd(11)} ${row.id.padEnd(26)} ${row.before} → ${row.after}`
		);

		yield* Effect.log(`${reference.id}\n${rows.join('\n')}`);
	}
});

const command = Command.make(
	'calibrate',
	{
		kicadCli: Argument.String('kicad-cli').pipe(
			Argument.withDescription('kicad-cli used to upgrade old board files and run DRC'),
			Argument.withDefault('kicad-cli')
		)
	},
	calibrate
);

if (import.meta.main) {
	command.pipe(
		Command.run({ version: '0.0.0' }),
		Effect.provide(Layer.mergeAll(BunServices.layer, FetchHttpClient.layer)),
		BunRuntime.runMain
	);
}
