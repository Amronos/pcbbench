import { Effect, FileSystem, Option, Schema, SchemaTransformation } from 'effect';
import { ChildProcess } from 'effect/process';
import { run } from '../command.ts';
import { isCodexRollout } from '../usage.ts';
import { gitCommand, RECORDING_REPO, type Source } from './recorder.ts';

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
	// The last tool call that started before the snapshot, the likeliest cause of its changes.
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

const iso = (ms: number) => new Date(ms).toISOString();

const isPlainText = Schema.is(Schema.String);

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

			const event = (fields: Omit<TranscriptEvent, 'thread' | 'startedAt' | 'endedAt'>) => {
				const added = { ...fields, thread, startedAt: at, endedAt: at };

				events.push(added);

				return added;
			};

			if (isPlainText(content)) {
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
				else if (b.type === 'tool_use')
					tools.set(
						b.id,
						event({ id: b.id, kind: 'tool', tool: b.name, input: clipText(b.input) })
					);
				else if (b.type === 'tool_result') {
					const call = tools.get(b.tool_use_id);

					if (call) Object.assign(call, { endedAt: at, output: clipText(b.content) });
				}
			}
		}
	}

	return events;
});

const CodexMessage = Schema.Struct({
	type: Schema.Literal('item_completed'),
	item: Schema.Struct({
		type: Schema.Literals(['UserMessage', 'AgentMessage']),
		id: Schema.String,
		content: Schema.Array(Schema.Struct({ text: Schema.optional(Schema.String) }))
	}),
	started_at_ms: Schema.optional(Schema.Number)
});

const CodexOutput = Schema.Union([
	Schema.String,
	Schema.Array(Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) }))
]);

const CodexEntry = Schema.Struct({
	timestamp: Schema.String,
	payload: Schema.Union([
		CodexMessage,
		Schema.Struct({
			type: Schema.Literal('custom_tool_call'),
			call_id: Schema.String,
			name: Schema.String,
			input: Schema.String
		}),
		Schema.Struct({
			type: Schema.Literal('function_call'),
			call_id: Schema.String,
			name: Schema.String,
			arguments: Schema.String
		}),
		Schema.Struct({
			type: Schema.Literals(['custom_tool_call_output', 'function_call_output']),
			call_id: Schema.String,
			output: CodexOutput
		})
	])
});

// Images are embedded as base64, which would crowd the text out of a clipped field.
const codexOutputText = (output: typeof CodexOutput.Type) =>
	isPlainText(output) ? output : output.map(({ type, text }) => text ?? `[${type}]`).join('\n');

export const codexTranscript = Effect.fn('codexTranscript')(function* (dir: string) {
	const events: TranscriptEvent[] = [];

	for (const path of yield* filesUnder(dir, isCodexRollout)) {
		const thread = path.replace(/\.jsonl$/, '');
		const tools = new Map<string, TranscriptEvent>();

		for (const { timestamp, payload } of yield* jsonLines(`${dir}/${path}`, CodexEntry)) {
			if (payload.type === 'item_completed') {
				const { id, type, content } = payload.item;

				events.push({
					id,
					thread,
					kind: type === 'UserMessage' ? 'prompt' : 'text',
					startedAt: payload.started_at_ms === undefined ? timestamp : iso(payload.started_at_ms),
					endedAt: timestamp,
					text: clipText(content.map(({ text }) => text ?? '').join('\n'))
				});
			} else if ('output' in payload) {
				const call = tools.get(payload.call_id);

				if (!call) continue;
				call.endedAt = timestamp;
				call.output = clipText(codexOutputText(payload.output));
			} else {
				const call: TranscriptEvent = {
					id: payload.call_id,
					thread,
					kind: 'tool',
					startedAt: timestamp,
					endedAt: timestamp,
					tool: payload.name,
					input: clipText('input' in payload ? payload.input : payload.arguments)
				};

				events.push(call);
				tools.set(call.id, call);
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

const decodeThread = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Struct({ parentThreadId: Schema.NullOr(Schema.String) }))
);

// The cache also contains smoke tests and other runs. Follow only links within the root's account.
const sprocketParts = Effect.fnUntraced(function* (dir: string, root: string) {
	const fs = yield* FileSystem.FileSystem;

	const files = yield* filesUnder(dir, (path) =>
		/^[^/]+\/[^/]+\/(thread\.json|parts\/[^/]+\.jsonl)$/.test(path)
	);

	const account = files.find((path) => path.split('/')[1] === root)?.split('/')[0];

	if (!account) return [];

	const children = new Map<string, string[]>();

	for (const path of files) {
		const [user, thread, file] = path.split('/');

		if (user !== account || file !== 'thread.json') continue;
		const metadata = decodeThread(yield* fs.readFileString(`${dir}/${path}`));

		if (Option.isNone(metadata) || !metadata.value.parentThreadId) continue;
		const parent = metadata.value.parentThreadId;
		const siblings = children.get(parent) ?? [];
		siblings.push(thread!);
		children.set(parent, siblings);
	}

	const included = new Set([root]);

	for (const parent of included) {
		for (const child of children.get(parent) ?? []) included.add(child);
	}

	return files.filter((path) => {
		const [user, thread, file] = path.split('/');

		return user === account && included.has(thread!) && file === 'parts';
	});
});

// Sprocket keeps each thread's history as numbered part files under <user>/<thread>/parts/.
export const sprocketTranscript = Effect.fn('sprocketTranscript')(function* (
	dir: string,
	root: string | undefined
) {
	const events: TranscriptEvent[] = [];

	if (!root) return events;
	const tools = new Map<string, TranscriptEvent>();

	for (const path of yield* sprocketParts(dir, root)) {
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

const git = (gitDir: string, args: string[]) => run(gitCommand(gitDir, args));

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

	if (events) {
		// Claude Code tells the agent the account's email, and its context summaries can repeat it.
		const email = (yield* run(ChildProcess.make('git', ['config', 'user.email']))).trim();

		yield* fs.writeFileString(
			`${outDir}/transcript.jsonl`,
			toJsonLines(events).replaceAll(email, '[email]')
		);
	}

	if (!(yield* fs.exists(gitDir))) return;
	const found = [...(yield* snapshots(gitDir, 'disk')), ...(yield* snapshots(gitDir, 'live'))];

	if (found.length === 0) return;
	yield* fs.writeFileString(
		`${outDir}/snapshots.jsonl`,
		toJsonLines(link(events ?? [], found).toSorted((a, b) => a.at.localeCompare(b.at)))
	);
	yield* git(gitDir, ['bundle', 'create', '-q', `${outDir}/recording.bundle`, '--all']);
});
