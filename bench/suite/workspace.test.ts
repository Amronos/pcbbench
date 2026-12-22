import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect, FileSystem } from 'effect';
import { fillPrompt } from '../runs.ts';
import { tasks } from './catalog.ts';
import { check, prepare } from './workspace.ts';

test('task briefs share the RP2350 closing instructions and render the default effort', async () => {
	const program = Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const marker = 'Choose everything else yourself.';
		const closings = new Set<string>();

		for (const task of tasks) {
			const template = yield* fs.readFileString(`${import.meta.dir}/../../${task.prompt}`);
			const prompt = fillPrompt(template, 'example');
			expect(template).toContain(marker);

			closings.add(
				template.slice(template.indexOf('in KiCad that PCBWay'), template.indexOf('\n')) +
					template.slice(template.indexOf(marker))
			);

			expect(prompt).toContain('`model` to example and `reasoning` to medium');
			expect(prompt).not.toContain('{{');
		}

		expect(closings.size).toBe(1);
	});

	await Effect.runPromise(program.pipe(Effect.provide(BunServices.layer)));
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
