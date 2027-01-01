import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Effect, FileSystem, Layer, Schema } from 'effect';
import { Argument, Command } from 'effect/cli';
import { FetchHttpClient } from 'effect/http';
import { ChildProcess } from 'effect/process';
import { parseBoard } from '../board.ts';
import { run } from '../command.ts';
import { checkValue, DEFECTS, injectDefects, outcome, TEXT_DEFECTS } from './defects.ts';
import { flooredDrc } from './drc.ts';
import { evaluate, FATAL } from './evaluate.ts';
import { fetchReference, REFERENCES, referencePaths, type Reference } from './references.ts';

const RESULTS = `${import.meta.dir}/results.json`;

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

	const { before: published, defects } = yield* injectDefects({ board, reference }, drc);

	const injectDrcDefect = Effect.fnUntraced(function* (defect: (typeof TEXT_DEFECTS)[number]) {
		const broken = yield* flooredDrc(paths, kicadCli, (pcb) => defect.edit(pcb, board));
		const modified = yield* evaluate(board, reference, broken);
		const before = checkValue(published, defect);
		const after = checkValue(modified, defect);

		return {
			id: defect.id,
			description: defect.description,
			check: defect.check,
			before,
			after,
			errorsByType: broken.byType,
			unconnectedItems: broken.unconnectedItems,
			shorts: broken.shorts,
			outcome: outcome(defect.expect, before, after)
		};
	});

	const drcDefects = yield* Effect.forEach(TEXT_DEFECTS, injectDrcDefect);
	const failures: string[] = [];

	if (drc.errors) failures.push(`${drc.errors} published DRC errors`);

	for (const label of Object.values(FATAL)) {
		const status = published.fatal[label]?.status;

		if (status !== 'passed') failures.push(`${label}: ${status ?? 'missing'}`);
	}

	const outcomes = new Map([...drcDefects, ...defects].map((row) => [row.id, row.outcome]));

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
		published,
		defects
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
