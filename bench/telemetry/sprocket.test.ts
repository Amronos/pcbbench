import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect, FileSystem } from 'effect';
import { report } from '../harnesses/sprocket/telemetry.ts';
import { summarize } from './sprocket.ts';

function tool(
	id: string,
	createdAt: number,
	status: string,
	output?:
		| { exitCode?: number; running?: boolean; sessionId?: string }
		| { sessionId: string; exitCode: number }[],
	cmd?: string,
	name = 'exec_cmd'
) {
	return JSON.stringify({
		kind: 'tool',
		runId: 'run',
		createdAt,
		tool: { toolInvocationId: id, name, status, input: { cmd }, output }
	});
}

test('joins background exits by session and counts overlapping calls once', () => {
	const start = tool('a', 10, 'started', undefined, 'kicad-route private.kicad_pcb');

	const summary = summarize([
		start,
		start,
		tool('a', 15, 'completed', { running: true, sessionId: 's' }),
		tool('b', 12, 'started'),
		tool('b', 22, 'completed', { exitCode: 0 }),
		tool('p', 20, 'started', undefined, undefined, 'poll_cmd'),
		tool('p', 30, 'completed', [{ sessionId: 's', exitCode: 1 }], undefined, 'poll_cmd'),
		tool('c', 40, 'started'),
		'{'
	]);

	expect(summary.tools.exec_cmd).toEqual({ attempted: 3, succeeded: 1, failed: 1, unknown: 1 });
	expect(summary.routing.kicadRouteBoardCommand.failed).toBe(1);
	expect(summary).toMatchObject({
		traceSpanMs: 30,
		toolInFlightMs: 20,
		pollInFlightMs: 10,
		untimedCalls: 1,
		skippedLines: 1
	});
	expect(JSON.stringify(summary)).not.toContain('private');
});

test('separates board commands, probes and script names from shell mentions', () => {
	const { routing } = summarize([
		tool('a', 1, 'completed', { exitCode: 0 }, 'kicad-route board.kicad_pcb'),
		tool('b', 2, 'completed', { exitCode: 0 }, 'kicad-route --help'),
		tool('c', 3, 'completed', { running: true }, 'python3 ./my_router.py'),
		tool('d', 4, 'completed', { exitCode: 0 }, 'echo kicad-route board.kicad_pcb'),
		tool('e', 5, 'completed', { exitCode: 0 }, 'kicad-route board.kicad_pcb || true'),
		tool('f', 6, 'completed', { exitCode: 0 }, 'cat my_router.py')
	]);

	expect(routing.kicadRouteBoardCommand.succeeded).toBe(1);
	expect(routing.kicadRouteOther.succeeded).toBe(1);
	expect(routing.possibleCustomRouterScript).toEqual({
		attempted: 1,
		succeeded: 0,
		failed: 0,
		unknown: 1
	});
});

test('collected logs select the recorded thread and run, keeping driver and trace timing separate', async () => {
	const summary = await Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* fs.makeTempDirectoryScoped();
			yield* fs.makeDirectory(`${dir}/sprocket`);
			yield* fs.writeFileString(
				`${dir}/sprocket/result.json`,
				JSON.stringify({
					threadId: 'target',
					sprocketRunId: 'run',
					startedAt: '2026-01-01T00:00:00Z',
					finishedAt: '2026-01-01T00:02:00Z',
					activeMinutes: 1
				})
			);

			for (const thread of ['target', 'other']) {
				const parts = `${dir}/sprocket-transcripts/account/${thread}/parts`;
				yield* fs.makeDirectory(parts, { recursive: true });
				yield* fs.writeFileString(`${parts}/0.jsonl`, tool(thread, 100, 'started'));
				yield* fs.writeFileString(
					`${parts}/1.jsonl`,
					[
						tool(thread, 200, 'completed', { exitCode: 0 }),
						JSON.stringify({ kind: 'prompt', runId: 'other', createdAt: 999 })
					].join('\n')
				);
			}

			return yield* report(dir);
		}).pipe(Effect.scoped, Effect.provide(BunServices.layer))
	);

	expect(summary).toMatchObject({
		parts: 2,
		elapsedMs: 120000,
		activeMinutes: 1,
		traceSpanMs: 100
	});
});
