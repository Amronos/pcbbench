import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { LIST_PRICES } from './runs.ts';
import { claudeCodeResultUsage, claudeCodeRetryMs, codexUsage } from './usage.ts';

const counts = ([input, cached, output]: number[]) => ({
	input_tokens: input,
	cached_input_tokens: cached,
	output_tokens: output,
	reasoning_output_tokens: 0
});

const tokenCount = (total: number[]) =>
	JSON.stringify({
		payload: { type: 'token_count', info: { total_token_usage: counts(total) } }
	});

test('overlapping Claude Code retry waits count once', async () => {
	const dir = mkdtempSync(`${tmpdir()}/claude-retries-`);

	const retry = (timestamp: string, retryInMs: number) =>
		JSON.stringify({ type: 'system', subtype: 'api_error', timestamp, retryInMs });

	writeFileSync(
		`${dir}/session.jsonl`,
		[
			retry('2026-01-01T00:00:00.000Z', 65_000),
			retry('2026-01-01T00:00:30.000Z', 35_000),
			retry('2026-01-01T00:02:00.000Z', 10_000)
		].join('\n')
	);

	const waited = await Effect.runPromise(
		claudeCodeRetryMs(dir).pipe(Effect.provide(BunServices.layer))
	);

	expect(waited).toBe(75_000);
});

test('codex requests are priced once each, at long-context rates above 272K input', async () => {
	const dir = mkdtempSync(`${tmpdir()}/codex-usage-`);

	writeFileSync(
		`${dir}/rollout-1.jsonl`,
		[
			tokenCount([100_000, 0, 1000]),
			tokenCount([100_000, 0, 1000]),
			tokenCount([400_000, 90_000, 2000])
		].join('\n')
	);

	const usage = await Effect.runPromise(
		codexUsage(dir, LIST_PRICES['gpt-6.3-astra']).pipe(Effect.provide(BunServices.layer))
	);

	expect(usage.tokens).toEqual({
		input: 310_000,
		cacheRead: 90_000,
		cacheWrite: 0,
		output: 2000,
		reasoning: 0
	});
	// $0.84 for the first request, then 210K × $16 + 90K × $0.80 + 1K × $60 per million.
	expect(usage.costUsd).toBe(4.33);
});

test("Claude Code's final totals price all Opus cache writes at the 1-hour rate", async () => {
	const dir = mkdtempSync(`${tmpdir()}/claude-result-`);

	const result = {
		type: 'result',
		modelUsage: {
			'claude-opus-5-6': {
				inputTokens: 100_000,
				cacheReadInputTokens: 1_000_000,
				cacheCreationInputTokens: 200_000,
				cacheCreationEphemeral1hInputTokens: 50_000,
				outputTokens: 10_000,
				thinkingTokens: 4000
			}
		}
	};

	writeFileSync(`${dir}/stdout.log`, `{"type":"system"}\n${JSON.stringify(result)}\n`);

	const usage = await Effect.runPromise(
		claudeCodeResultUsage(dir, LIST_PRICES['opus-5.6']).pipe(Effect.provide(BunServices.layer))
	);

	// 100K × $4 + 1M × $0.20 + 200K × $8 + 10K × $20 per million.
	expect(usage.costUsd).toBe(2.4);
});

test.each(['opus-5.5', 'opus-5.6'] as const)(
	'%s session logs price all cache writes at the 1-hour rate without duration metadata',
	async (model) => {
		const dir = mkdtempSync(`${tmpdir()}/claude-session-`);

		writeFileSync(
			`${dir}/session.jsonl`,
			JSON.stringify({
				type: 'assistant',
				message: { id: 'msg-1', usage: { cache_creation_input_tokens: 200_000 } }
			})
		);

		const usage = await Effect.runPromise(
			claudeCodeResultUsage(dir, LIST_PRICES[model]).pipe(Effect.provide(BunServices.layer))
		);

		expect(usage.tokens.cacheWrite).toBe(200_000);
		expect(usage.costUsd).toBe(1.6);
	}
);
