import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect, Schema } from 'effect';
import { registerRuns, renderPrompt, resultIdentity, run, runSetup } from './runs.ts';

const config = ['rp2350-devboard', 'sprocket', 'opus-5.5', 'linux'] as const;
const first = run(...config);
const repeat = run(...config, { attempt: 2 });
const high = run(...config, { effort: 'high' });

test('original and repeated attempts keep distinct ids across registry order and smoke suffixes', () => {
	expect(first.id).toBe('rp2350-devboard/sprocket--opus-5.5');
	expect(repeat.id).toBe(`${first.id}--medium--2`);
	expect(high.id).toBe(`${first.id}--high--1`);
	expect(runSetup(`${high.id}--smoke`, [first, high])).toEqual(high);
	expect(runSetup(high.id, [high, first])).toEqual(high);
	expect(() => registerRuns([first, run(...config, { attempt: 1 })])).toThrow('Duplicate');
});

test('prompt digest identifies the rendered instructions, not the attempt', async () => {
	const runs = [first, repeat, high];

	const [original, second, changed] = await Effect.runPromise(
		Effect.forEach(runs, (r) => renderPrompt(r.id, r.harness, r.model, undefined, runs)).pipe(
			Effect.provide(BunServices.layer)
		)
	);

	expect(second.provenance.attempt).toBe(2);
	expect(second.provenance.promptSha256).toBe(original.provenance.promptSha256);
	expect(changed.prompt).toContain('`reasoning` to high');
	expect(changed.provenance.promptSha256).not.toBe(original.provenance.promptSha256);
});

test('collection requires the result to match the run', () => {
	const matches = Schema.is(resultIdentity(repeat, {}));

	const result = {
		runId: repeat.id,
		harness: repeat.harness,
		model: repeat.model,
		reasoning: 'medium',
		attempt: 2,
		promptSha256: 'a'.repeat(64)
	};

	expect(matches(result)).toBe(true);
	expect(matches({ ...result, attempt: 1 })).toBe(false);
	expect(matches({ ...result, reasoning: 'high' })).toBe(false);
	expect(matches({ ...result, promptSha256: undefined })).toBe(false);
});
