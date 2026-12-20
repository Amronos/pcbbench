import { Option, Schema } from 'effect';

const CommandResult = Schema.Struct({
	sessionId: Schema.optional(Schema.String),
	exitCode: Schema.optional(Schema.NullOr(Schema.Int)),
	running: Schema.optional(Schema.Boolean),
	success: Schema.optional(Schema.Boolean),
	timedOut: Schema.optional(Schema.Boolean)
});

const Tool = Schema.Struct({
	toolInvocationId: Schema.NonEmptyString,
	name: Schema.NonEmptyString,
	status: Schema.String,
	input: Schema.optional(Schema.Unknown),
	output: Schema.optional(Schema.Unknown)
});

const decodePart = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			kind: Schema.String,
			runId: Schema.String,
			createdAt: Schema.Int,
			tool: Schema.optional(Tool)
		})
	)
);

const command = Schema.decodeUnknownOption(Schema.Struct({ cmd: Schema.String }));
const result = Schema.decodeUnknownOption(CommandResult);
const polls = Schema.decodeUnknownOption(Schema.Array(CommandResult));

type Call = {
	name: string;
	start?: number;
	end?: number;
	status?: string;
	output?: typeof CommandResult.Type;
	evidence?: ReturnType<typeof routingEvidence>;
};

type Interval = [number, number];

function unionMs(intervals: Interval[]) {
	let total = 0;
	let until = -Infinity;

	for (const [start, end] of intervals.sort(([a], [b]) => a - b)) {
		total += Math.max(0, end - Math.max(start, until));
		until = Math.max(end, until);
	}

	return total;
}

const probeFlags = new Set([
	'-h',
	'--help',
	'--version',
	'--capabilities',
	'--list-groups',
	'--preview',
	'--undo',
	'--impedance-declare-only'
]);

// A shell chain's exit code doesn't tell us which command succeeded.
function routingEvidence(cmd: string) {
	if (/[;&|<>`$()#\n\\'"*?]/.test(cmd)) return;
	const words = cmd.trim().split(/\s+/);
	const executable = words[0].split('/').at(-1);

	if (executable === 'kicad-route') {
		const board = words.some((word) => word.endsWith('.kicad_pcb'));

		return board && !words.some((word) => probeFlags.has(word))
			? 'kicadRouteBoardCommand'
			: 'kicadRouteOther';
	}

	const script = /^(?:python[\d.]*|bun|node|bash|sh)$/.test(executable ?? '') ? words[1] : words[0];

	if (
		script &&
		/(?:route|routing)[\w-]*\.(?:py|js|ts|sh)$/i.test(script) &&
		!script.includes('/py_router/')
	)
		return 'possibleCustomRouterScript';
}

const counts = () => ({ attempted: 0, succeeded: 0, failed: 0, unknown: 0 });

function outcome(call: Call, output: typeof CommandResult.Type | undefined) {
	if (call.status === 'failed' || call.status === 'error' || output?.timedOut) return 'failed';

	if (call.status !== 'completed' || output?.running) return 'unknown';

	if (output?.success === false) return 'failed';

	if (call.name !== 'exec_cmd') return 'succeeded';

	if (output?.exitCode == null) return 'unknown';

	return output.exitCode === 0 ? 'succeeded' : 'failed';
}

export function summarize(lines: Iterable<string>, runId?: string) {
	const calls = new Map<string, Call>();
	const exits = new Map<string, typeof CommandResult.Type>();
	let first = Infinity;
	let last = -Infinity;
	let skippedLines = 0;
	let parts = 0;

	for (const line of lines) {
		if (!line.trim()) continue;
		const part = Option.getOrUndefined(decodePart(line));

		if (!part || (part.kind === 'tool' && !part.tool)) {
			skippedLines++;
			continue;
		}

		if (runId && part.runId !== runId) continue;
		parts++;
		first = Math.min(first, part.createdAt);
		last = Math.max(last, part.createdAt);

		if (part.kind !== 'tool' || !part.tool) continue;
		const event = part.tool;
		const call: Call = calls.get(event.toolInvocationId) ?? { name: event.name };

		calls.set(event.toolInvocationId, call);

		if (event.name === 'exec_cmd') {
			const input = Option.getOrUndefined(command(event.input));

			if (input) call.evidence = routingEvidence(input.cmd);
		}

		if (event.status === 'started') {
			call.start = part.createdAt;
			continue;
		}

		call.end = part.createdAt;
		call.status = event.status;
		call.output = Option.getOrUndefined(result(event.output));

		if (event.name === 'poll_cmd' && event.status === 'completed') {
			for (const entry of Option.getOrUndefined(polls(event.output)) ?? []) {
				if (entry.sessionId && !entry.running && (entry.exitCode != null || entry.timedOut))
					exits.set(entry.sessionId, entry);
			}
		}
	}

	const tools = new Map<string, ReturnType<typeof counts>>();

	const routing = {
		kicadRouteBoardCommand: counts(),
		kicadRouteOther: counts(),
		possibleCustomRouterScript: counts()
	};

	const intervals: Interval[] = [];
	const polling: Interval[] = [];

	for (const call of calls.values()) {
		const { name, start, end, output, evidence } = call;
		const stats = tools.get(name) ?? counts();

		const final =
			name === 'exec_cmd' && output?.running && output.sessionId
				? exits.get(output.sessionId)
				: output;

		const status = outcome(call, final);
		tools.set(name, stats);

		for (const group of evidence ? [stats, routing[evidence]] : [stats]) {
			group.attempted++;
			group[status]++;
		}

		if (start !== undefined && end !== undefined && start <= end) {
			intervals.push([start, end]);

			if (name.startsWith('poll_')) polling.push([start, end]);
		}
	}

	return {
		parts,
		skippedLines,
		untimedCalls: calls.size - intervals.length,
		traceSpanMs: parts ? last - first : null,
		toolInFlightMs: unionMs(intervals),
		pollInFlightMs: unionMs(polling),
		tools: Object.fromEntries(tools),
		routing
	};
}
