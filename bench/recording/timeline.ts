import { Effect, FileSystem, Option, Schema, SchemaTransformation } from 'effect';
import { ChildProcess } from 'effect/process';
import { run } from '../command.ts';
import { RECORDING_REPO, type Source } from './recorder.ts';

// One step of an agent's transcript, in the same shape for every harness.
export type TranscriptEvent = {
	id: string;
	thread: string;
	kind: 'prompt' | 'text' | 'reasoning' | 'tool';
	startedAt: string;
	endedAt: string;
	text?: string;
	tool?: string;
	input?: string;
	output?: string;
};

export type Snapshot = {
	commit: string;
	source: Source;
	at: string;
	files: string[];
	// The last tool call that started before the snapshot, which is what changed the files.
	event: string | null;
};

// Tool outputs can hold whole board files; the raw logs keep everything.
const MAX_FIELD = 32_000;

const clipText = (text: string) =>
	text.length <= MAX_FIELD
		? text
		: `${text.slice(0, MAX_FIELD)}… [${text.length - MAX_FIELD} more characters]`;

// A tool's input or output as a reader sees it: text as it is, anything else as JSON.
const PayloadText = Schema.Union([
	Schema.String,
	Schema.Json.pipe(
		Schema.decodeTo(
			Schema.String,
			SchemaTransformation.transform({
				decode: (json) => JSON.stringify(json),
				encode: (text) => JSON.parse(text)
			})
		)
	)
]);

const isPlainPrompt = Schema.is(Schema.String);

const iso = (ms: number) => new Date(ms).toISOString();

const jsonLines = Effect.fnUntraced(function* <S extends Schema.ConstraintDecoder<unknown>>(
	path: string,
	schema: S
) {
	const decode = Schema.decodeUnknownOption(Schema.fromJsonString(schema));
	const text = yield* (yield* FileSystem.FileSystem).readFileString(path);

	return text.split('\n').flatMap((line) => Option.toArray(decode(line)));
});

const filesUnder = Effect.fnUntraced(function* (dir: string, isWanted: (path: string) => boolean) {
	const fs = yield* FileSystem.FileSystem;

	if (!(yield* fs.exists(dir))) return [];

	return (yield* fs.readDirectory(dir, { recursive: true })).filter(isWanted).toSorted();
});

const ClaudeEntry = Schema.Struct({
	type: Schema.Literals(['user', 'assistant']),
	uuid: Schema.String,
	timestamp: Schema.String,
	message: Schema.Struct({
		content: Schema.Union([Schema.String, Schema.Array(Schema.Unknown)])
	})
});

const ClaudeBlock = Schema.Union([
	Schema.Struct({ type: Schema.Literal('text'), text: Schema.String }),
	Schema.Struct({ type: Schema.Literal('thinking'), thinking: Schema.String }),
	Schema.Struct({
		type: Schema.Literal('tool_use'),
		id: Schema.String,
		name: Schema.String,
		input: PayloadText
	}),
	Schema.Struct({
		type: Schema.Literal('tool_result'),
		tool_use_id: Schema.String,
		content: PayloadText
	})
]);

const decodeClaudeBlock = Schema.decodeUnknownOption(ClaudeBlock);

// Each Claude Code session file is one thread. A tool call ends when its result comes back.
export const claudeCodeTranscript = Effect.fn('claudeCodeTranscript')(function* (dir: string) {
	const events: TranscriptEvent[] = [];
	const tools = new Map<string, TranscriptEvent>();

	for (const path of yield* filesUnder(dir, (path) => path.endsWith('.jsonl'))) {
		const thread = path.replace(/\.jsonl$/, '');

		for (const entry of yield* jsonLines(`${dir}/${path}`, ClaudeEntry)) {
			const at = entry.timestamp;
			const { content } = entry.message;

			const event = (fields: Omit<TranscriptEvent, 'thread' | 'startedAt' | 'endedAt'>) =>
				events.push({ ...fields, thread, startedAt: at, endedAt: at });

			if (isPlainPrompt(content)) {
				event({ id: entry.uuid, kind: 'prompt', text: clipText(content) });

				continue;
			}

			for (const [i, raw] of content.entries()) {
				const block = decodeClaudeBlock(raw);

				if (Option.isNone(block)) continue;
				const b = block.value;
				const id = `${entry.uuid}:${i}`;

				if (b.type === 'text')
					event({ id, kind: entry.type === 'user' ? 'prompt' : 'text', text: clipText(b.text) });
				else if (b.type === 'thinking' && b.thinking)
					event({ id, kind: 'reasoning', text: clipText(b.thinking) });
				else if (b.type === 'tool_use') {
					event({ id: b.id, kind: 'tool', tool: b.name, input: clipText(b.input) });

					tools.set(b.id, events.at(-1)!);
				} else if (b.type === 'tool_result') {
					const call = tools.get(b.tool_use_id);

					if (call) Object.assign(call, { endedAt: at, output: clipText(b.content) });
				}
			}
		}
	}

	return events;
});

const SprocketItem = Schema.Union([
	Schema.Struct({
		type: Schema.Literals(['text', 'reasoning']),
		id: Schema.String,
		text: Schema.String,
		startedAt: Schema.Number,
		completedAt: Schema.Number
	}),
	Schema.Struct({
		type: Schema.Literal('tool-call'),
		callId: Schema.String,
		name: Schema.String,
		input: PayloadText,
		startedAt: Schema.Number
	})
]);

const SprocketPart = Schema.Union([
	Schema.Struct({
		kind: Schema.Literal('prompt'),
		sourceKey: Schema.String,
		createdAt: Schema.Number,
		prompt: Schema.Struct({ text: Schema.String })
	}),
	Schema.Struct({
		kind: Schema.Literal('completion'),
		createdAt: Schema.Number,
		completion: Schema.Struct({ items: Schema.Array(Schema.Unknown) })
	}),
	Schema.Struct({
		kind: Schema.Literal('tool'),
		createdAt: Schema.Number,
		tool: Schema.Struct({
			callId: Schema.String,
			status: Schema.String,
			output: Schema.optional(PayloadText)
		})
	})
]);

const decodeSprocketItem = Schema.decodeUnknownOption(SprocketItem);

// Sprocket keeps each thread's history as numbered part files under <user>/<thread>/parts/.
export const sprocketTranscript = Effect.fn('sprocketTranscript')(function* (dir: string) {
	const events: TranscriptEvent[] = [];
	const tools = new Map<string, TranscriptEvent>();

	for (const path of yield* filesUnder(dir, (path) => /\/parts\/[^/]+\.jsonl$/.test(path))) {
		const thread = path.split('/').at(-3)!;

		for (const part of yield* jsonLines(`${dir}/${path}`, SprocketPart)) {
			if (part.kind === 'prompt') {
				const at = iso(part.createdAt);

				events.push({
					id: part.sourceKey,
					thread,
					kind: 'prompt',
					startedAt: at,
					endedAt: at,
					text: clipText(part.prompt.text)
				});
			} else if (part.kind === 'completion') {
				for (const item of part.completion.items.flatMap((raw) =>
					Option.toArray(decodeSprocketItem(raw))
				)) {
					if (item.type === 'tool-call') {
						const at = iso(item.startedAt);

						const call: TranscriptEvent = {
							id: item.callId,
							thread,
							kind: 'tool',
							startedAt: at,
							endedAt: at,
							tool: item.name,
							input: clipText(item.input)
						};

						events.push(call);
						tools.set(item.callId, call);
					} else if (item.text) {
						events.push({
							id: item.id,
							thread,
							kind: item.type,
							startedAt: iso(item.startedAt),
							endedAt: iso(item.completedAt),
							text: clipText(item.text)
						});
					}
				}
			} else if (part.tool.status !== 'started') {
				const call = tools.get(part.tool.callId);

				if (call)
					Object.assign(call, {
						endedAt: iso(part.createdAt),
						output: part.tool.output && clipText(part.tool.output)
					});
			}
		}
	}

	return events;
});

const git = (gitDir: string, args: string[]) =>
	run(
		ChildProcess.make('git', args, { stdin: 'ignore', env: { GIT_DIR: gitDir }, extendEnv: true })
	);

const snapshots = Effect.fnUntraced(function* (gitDir: string, source: Source) {
	const refs = yield* git(gitDir, ['for-each-ref', '--format=%(refname)', `refs/heads/${source}`]);

	if (!refs.trim()) return [];

	const log = yield* git(gitDir, [
		'log',
		'--reverse',
		'--format=@%H %s',
		'--name-only',
		`refs/heads/${source}`
	]);

	const found: Omit<Snapshot, 'event'>[] = [];

	for (const line of log.split('\n').filter(Boolean)) {
		if (line.startsWith('@')) {
			const [commit = '', at = ''] = line.slice(1).split(' ');

			found.push({ commit, source, at, files: [] });
		} else found.at(-1)?.files.push(line);
	}

	return found;
});

function link(events: readonly TranscriptEvent[], found: readonly Omit<Snapshot, 'event'>[]) {
	const calls = events
		.filter((event) => event.kind === 'tool')
		.toSorted((a, b) => a.startedAt.localeCompare(b.startedAt));

	return found.map((snapshot): Snapshot => {
		const event = calls.findLast((call) => call.startedAt <= snapshot.at);

		return { ...snapshot, event: event?.id ?? null };
	});
}

const toJsonLines = (rows: readonly unknown[]) =>
	rows.map((row) => `${JSON.stringify(row)}\n`).join('');

// Writes the recording into the run's folder: every snapshot as a git bundle, the transcript,
// and the snapshot list with the tool call behind each one.
export const writeRecording = Effect.fn('writeRecording')(function* (
	resultsDir: string,
	outDir: string,
	events: readonly TranscriptEvent[] | null
) {
	const fs = yield* FileSystem.FileSystem;
	const gitDir = `${resultsDir}/${RECORDING_REPO}`;

	yield* fs.makeDirectory(outDir, { recursive: true });

	if (events) yield* fs.writeFileString(`${outDir}/transcript.jsonl`, toJsonLines(events));

	if (!(yield* fs.exists(gitDir))) return;
	const found = [...(yield* snapshots(gitDir, 'disk')), ...(yield* snapshots(gitDir, 'live'))];

	if (found.length === 0) return;
	yield* fs.writeFileString(
		`${outDir}/snapshots.jsonl`,
		toJsonLines(link(events ?? [], found).toSorted((a, b) => a.at.localeCompare(b.at)))
	);
	yield* git(gitDir, ['bundle', 'create', '-q', `${outDir}/recording.bundle`, '--all']);
});
