import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect, FileSystem } from 'effect';
import { fillPrompt } from '../runs.ts';
import { tasks } from './catalog.ts';
import { check, layoutResult, prepare } from './workspace.ts';

test('task briefs share the RP2350 closing instructions and render the default effort', async () => {
	const program = Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const marker = 'Choose everything else yourself.';
		const common = new Set<string>();
		const designs = new Set<string>();

		for (const task of tasks) {
			const template = yield* fs.readFileString(`${import.meta.dir}/../../${task.prompt}`);
			const prompt = fillPrompt(template, 'example');
			expect(template).toContain(marker);
			const closing = template.slice(template.indexOf(marker));
			common.add(closing.replace(/^(?:- .+\n)+(?=- A `README\.md`)/m, ''));

			if (task.mode === 'Design') {
				designs.add(
					template.slice(template.indexOf('in KiCad that PCBWay'), template.indexOf('\n')) + closing
				);
			} else {
				expect(closing).not.toContain('fab/');
			}

			expect(prompt).toContain('`model` to example and `reasoning` to medium');
			expect(prompt).not.toContain('{{');
		}

		expect(common.size).toBe(1);
		expect(designs.size).toBe(1);
	});

	await Effect.runPromise(program.pipe(Effect.provide(BunServices.layer)));
});

test('passing pair and load measurements still require engineering review', async () => {
	const result = await Effect.runPromise(
		check({
			id: 'pd-hub',
			directory: import.meta.dir,
			measurements: `${import.meta.dir}/../high-speed/fixtures/pd-hub.json`
		}).pipe(Effect.provide(BunServices.layer))
	);

	expect(result).toMatchObject({ status: 'unverified', measurements: { pass: true } });
});

test('prepare renders the RP2350 brief once and leaves a fresh workspace unverified', async () => {
	const program = Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const root = yield* fs.makeTempDirectoryScoped();
		const options = { id: 'rp2350-devboard', directory: `${root}/board`, model: 'example' };
		const { prompt } = yield* prepare({ ...options, effort: 'high' });

		expect((yield* Effect.flip(prepare(options))).message).toContain('already exists');
		expect(yield* fs.readFileString(prompt)).toContain(
			'`model` to example and `reasoning` to high'
		);
		expect((yield* check(options)).status).toBe('unverified');
	});

	await Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(BunServices.layer)));
});

test('revision checks distinguish an unchanged project from a missing locked file', async () => {
	const program = Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const root = yield* fs.makeTempDirectoryScoped();
		const options = { id: 'regulator-revision', directory: `${root}/board` };
		const { prompt } = yield* prepare({ ...options, model: 'example', effort: 'low' });

		expect(yield* fs.readFileString(prompt)).toContain('`model` to example and `reasoning` to low');
		expect(yield* check(options)).toMatchObject({ status: 'unverified', preservation: 'passed' });
		yield* fs.remove(`${options.directory}/power.kicad_sch`);
		expect(yield* check(options)).toMatchObject({ status: 'failed', preservation: 'failed' });
	});

	await Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(BunServices.layer)));
});

test('layout failures require matching checker evidence, not just exit 1', async () => {
	const report = JSON.stringify({
		task: 'iox32',
		passed: false,
		revision: 'fixture',
		kit_sha256: 'kit',
		board_sha256: 'board',
		fixed_input_issues: ['outline'],
		kicad: '10',
		violations: {},
		unconnected: 0,
		parity: 0,
		vias: 0,
		tracks: 0
	});

	expect((await Effect.runPromise(layoutResult('iox32', report, '', 1))).status).toBe('failed');

	for (const result of [
		layoutResult('iox32', '', 'Traceback', 1),
		layoutResult('iox32', report, '', 0),
		layoutResult('buck', report, '', 1),
		layoutResult('iox32', '', 'missing kit', 2)
	]) {
		expect((await Effect.runPromise(Effect.flip(result)))._tag).toBe('SuiteError');
	}
});
