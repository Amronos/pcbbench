import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect, FileSystem, type Schema } from 'effect';
import { codexTranscript } from './timeline.ts';

const at = (second: number) => `2026-12-26T17:28:0${second}.000Z`;

const entry = (second: number, payload: Schema.JsonObject) =>
	JSON.stringify({ timestamp: at(second), payload });

const transcript = (...rollouts: string[][]) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* fs.makeTempDirectoryScoped();

			for (const [i, lines] of rollouts.entries()) {
				yield* fs.writeFileString(`${dir}/rollout-${i}.jsonl`, lines.join('\n'));
			}

			return yield* codexTranscript(dir);
		}).pipe(Effect.scoped, Effect.provide(BunServices.layer))
	);

test('Codex matches interleaved tool results by call ID within each rollout', async () => {
	const events = await transcript(
		[
			entry(0, { type: 'session_meta', creator_account_id: 'account' }),
			entry(1, {
				type: 'item_completed',
				item: { type: 'UserMessage', id: 'prompt', content: [{ type: 'text', text: 'Design it' }] }
			}),
			entry(3, {
				type: 'item_completed',
				item: { type: 'AgentMessage', id: 'reply', content: [{ type: 'Text', text: 'Starting' }] },
				started_at_ms: Date.parse(at(2))
			}),
			entry(4, { type: 'custom_tool_call', call_id: 'exec', name: 'exec', input: 'render()' }),
			entry(5, { type: 'function_call', call_id: 'wait', name: 'wait', arguments: '{}' }),
			entry(6, {
				type: 'custom_tool_call_output',
				call_id: 'exec',
				output: [
					{ type: 'input_text', text: 'Rendered' },
					{ type: 'input_image', image_url: 'data:image/png;base64,AAAA' }
				]
			}),
			entry(7, { type: 'function_call_output', call_id: 'wait', output: 'Done' })
		],
		[entry(8, { type: 'function_call_output', call_id: 'wait', output: 'Other thread' })]
	);

	const thread = 'rollout-0';

	expect(events).toEqual([
		{ id: 'prompt', thread, kind: 'prompt', startedAt: at(1), endedAt: at(1), text: 'Design it' },
		{ id: 'reply', thread, kind: 'text', startedAt: at(2), endedAt: at(3), text: 'Starting' },
		{
			id: 'exec',
			thread,
			kind: 'tool',
			startedAt: at(4),
			endedAt: at(6),
			tool: 'exec',
			input: 'render()',
			output: 'Rendered\n[input_image]'
		},
		{
			id: 'wait',
			thread,
			kind: 'tool',
			startedAt: at(5),
			endedAt: at(7),
			tool: 'wait',
			input: '{}',
			output: 'Done'
		}
	]);
});
