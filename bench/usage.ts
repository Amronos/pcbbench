import { Effect, FileSystem, Option, Schema } from 'effect';
import { round } from './geometry.ts';
import type { ListPrices } from './runs.ts';

export type TokenUsage = {
	input: number;
	cacheRead: number;
	cacheWrite: number;
	output: number;
	reasoning: number;
};

// One model call. Output includes reasoning, and cacheWrite includes cacheWrite1h.
type Request = TokenUsage & { cacheWrite1h: number; contextTokens: number };

export type PricedUsage = { tokens: TokenUsage; costUsd: number };

const noTokens = (): TokenUsage => ({
	input: 0,
	cacheRead: 0,
	cacheWrite: 0,
	output: 0,
	reasoning: 0
});

function priceRequests(requests: readonly Request[], prices: ListPrices): PricedUsage {
	const tokens = noTokens();
	const long = prices.longContext;
	let costUsd = 0;

	for (const request of requests) {
		const rates = long && request.contextTokens > long.aboveInputTokens ? long : prices;
		const cacheWrite5m = request.cacheWrite - request.cacheWrite1h;

		costUsd +=
			(request.input * rates.input +
				request.cacheRead * rates.cacheRead +
				cacheWrite5m * rates.cacheWrite +
				request.cacheWrite1h * (prices.cacheWrite1h ?? rates.cacheWrite) +
				request.output * rates.output) /
			1e6;

		for (const key of ['input', 'cacheRead', 'cacheWrite', 'output', 'reasoning'] as const)
			tokens[key] += request[key];
	}

	return { tokens, costUsd: round(costUsd) };
}

const logEntries = Effect.fnUntraced(function* <S extends Schema.ConstraintDecoder<unknown>>(
	dir: string,
	isLog: (path: string) => boolean,
	entry: S
) {
	const fs = yield* FileSystem.FileSystem;
	const decode = Schema.decodeUnknownOption(Schema.fromJsonString(entry));
	const paths = (yield* fs.readDirectory(dir, { recursive: true })).filter(isLog);

	return yield* Effect.forEach(paths, (path) =>
		fs
			.readFileString(`${dir}/${path}`)
			.pipe(Effect.map((text) => text.split('\n').flatMap((line) => Option.toArray(decode(line)))))
	);
});

const optionalCount = Schema.optional(Schema.NullOr(Schema.Number));

const ClaudeCodeEntry = Schema.Struct({
	type: Schema.Literal('assistant'),
	message: Schema.Struct({
		id: Schema.String,
		usage: Schema.Struct({
			input_tokens: optionalCount,
			cache_read_input_tokens: optionalCount,
			cache_creation_input_tokens: optionalCount,
			cache_creation: Schema.optional(
				Schema.NullOr(Schema.Struct({ ephemeral_1h_input_tokens: optionalCount }))
			),
			output_tokens: optionalCount,
			output_tokens_details: Schema.optional(
				Schema.NullOr(Schema.Struct({ thinking_tokens: optionalCount }))
			)
		})
	})
});

// Claude Code writes one line per streamed content block, all carrying the same message id and usage.
export const claudeCodeUsage = Effect.fn('claudeCodeUsage')(function* (
	dir: string,
	prices: ListPrices
) {
	const seen = new Set<string>();
	const requests: Request[] = [];

	const files = yield* logEntries(dir, (path) => path.endsWith('.jsonl'), ClaudeCodeEntry);

	for (const entry of files.flat()) {
		const { id, usage: counts } = entry.message;

		if (seen.has(id)) continue;
		seen.add(id);
		const input = counts.input_tokens ?? 0;
		const cacheRead = counts.cache_read_input_tokens ?? 0;
		const cacheWrite = counts.cache_creation_input_tokens ?? 0;

		requests.push({
			input,
			cacheRead,
			cacheWrite,
			cacheWrite1h: counts.cache_creation?.ephemeral_1h_input_tokens ?? 0,
			output: counts.output_tokens ?? 0,
			reasoning: counts.output_tokens_details?.thinking_tokens ?? 0,
			contextTokens: input + cacheRead + cacheWrite
		});
	}

	return priceRequests(requests, prices);
});

const ClaudeCodeRetry = Schema.Struct({
	subtype: Schema.Literal('api_error'),
	timestamp: Schema.String,
	retryInMs: Schema.Number
});

const ClaudeCodeResult = Schema.Struct({
	type: Schema.Literal('result'),
	modelUsage: Schema.Record(
		Schema.String,
		Schema.Struct({
			inputTokens: Schema.Number,
			cacheReadInputTokens: Schema.Number,
			cacheCreationInputTokens: Schema.Number,
			cacheCreationEphemeral1hInputTokens: Schema.Number,
			outputTokens: Schema.Number,
			thinkingTokens: Schema.Number
		})
	)
});

// `claude -p` ends with running totals that include web search's own model calls, which the session logs leave out.
export const claudeCodeResultUsage = Effect.fn('claudeCodeResultUsage')(function* (
	dir: string,
	prices: ListPrices
) {
	const files = yield* logEntries(dir, (path) => path === 'stdout.log', ClaudeCodeResult);
	const result = files.flat().at(-1);

	if (!result) return yield* claudeCodeUsage(dir, prices);

	const requests = Object.values(result.modelUsage).map((counts) => ({
		input: counts.inputTokens,
		cacheRead: counts.cacheReadInputTokens,
		cacheWrite: counts.cacheCreationInputTokens,
		cacheWrite1h: counts.cacheCreationEphemeral1hInputTokens,
		output: counts.outputTokens,
		reasoning: counts.thinkingTokens,
		contextTokens: 0
	}));

	return priceRequests(requests, prices);
});

export const claudeCodeRetryMs = Effect.fn('claudeCodeRetryMs')(function* (dir: string) {
	const files = yield* logEntries(dir, (path) => path.endsWith('.jsonl'), ClaudeCodeRetry);

	const waits = files
		.flat()
		.map(({ timestamp, retryInMs }) => ({ start: Date.parse(timestamp), wait: retryInMs }))
		.toSorted((a, b) => a.start - b.start);

	// Claude Code logs a long wait again every 30 seconds with the time left, so waits overlap.
	let total = 0;
	let countedUntil = 0;

	for (const { start, wait } of waits) {
		const end = start + wait;

		total += Math.max(0, end - Math.max(start, countedUntil));
		countedUntil = Math.max(countedUntil, end);
	}

	return total;
});

const CodexEntry = Schema.Struct({
	payload: Schema.Struct({
		type: Schema.Literal('token_count'),
		info: Schema.Struct({
			total_token_usage: Schema.Struct({
				input_tokens: Schema.Number,
				cached_input_tokens: Schema.Number,
				cache_write_input_tokens: optionalCount,
				output_tokens: Schema.Number,
				reasoning_output_tokens: Schema.Number
			})
		})
	})
});

export const isCodexRollout = (path: string) => /(^|\/)rollout-[^/]*\.jsonl$/.test(path);

// Each Codex rollout (the main agent and every subagent) keeps running totals. Codex repeats a token_count
// without a new request, so each request is where the total grows. Its input_tokens includes cached reads and writes,
// so the input growth is the request's context.
export const codexUsage = Effect.fn('codexUsage')(function* (dir: string, prices: ListPrices) {
	const files = yield* logEntries(dir, isCodexRollout, CodexEntry);
	const requests: Request[] = [];

	for (const entries of files) {
		let previous = noTokens();

		for (const total of entries.map((entry) => entry.payload.info.total_token_usage)) {
			const current = {
				input: total.input_tokens,
				cacheRead: total.cached_input_tokens,
				cacheWrite: total.cache_write_input_tokens ?? 0,
				output: total.output_tokens,
				reasoning: total.reasoning_output_tokens
			};

			const contextTokens = current.input - previous.input;

			if (contextTokens === 0 && current.output === previous.output) continue;
			const cacheRead = current.cacheRead - previous.cacheRead;
			const cacheWrite = current.cacheWrite - previous.cacheWrite;

			requests.push({
				input: contextTokens - cacheRead - cacheWrite,
				cacheRead,
				cacheWrite,
				cacheWrite1h: 0,
				output: current.output - previous.output,
				reasoning: current.reasoning - previous.reasoning,
				contextTokens
			});
			previous = current;
		}
	}

	return priceRequests(requests, prices);
});
