import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseBoard, runDirectory } from '../../board.ts';
import { commonChecks } from '../../common.ts';
import { LIMITS } from '../../rubric.ts';
import { audit } from './audit.ts';
import { CIRCUIT_LABELS, type Finding } from './circuit.ts';
import { CONNECTOR_REVIEW } from './connector-review.ts';
import { rubric, type Evidence } from './rubric.ts';

const id = 'rp2350-devboard/backplane--opus-5.6';
const directory = runDirectory(id);

const board = parseBoard(
	readFileSync(`${directory}/output/boards/rp2350-devboard/rp2350-devboard.kicad_pcb`, 'utf8')
);

const metrics: Evidence & Parameters<typeof audit>[1] = JSON.parse(
	readFileSync(`${directory}/metrics.json`, 'utf8')
);

const audited = audit(board, metrics);
const review = CONNECTOR_REVIEW.get(id)!;
const baseline = rubric(metrics, audited, review, board);

test('task and shared checks have independent budgets', () => {
	const common = commonChecks(metrics, board);
	const task = baseline.checks.slice(0, -common.length);
	expect(task.reduce((total, check) => total + check.points, 0)).toBe(70);
	expect(task.filter((check) => check.status === 'unverified')).toEqual([]);
	expect(baseline.blockers).toEqual([]);
});

function change(name: keyof typeof audited.circuit, finding: Finding) {
	const circuit = { ...audited.circuit, [name]: finding };

	return rubric(metrics, { ...audited, circuit }, review, board);
}

test.each(['battery', 'flash', 'wifiBle', 'qwiic', 'rgbLed'] as const)(
	'%s unknown costs only its weight',
	(name) => {
		const result = change(name, { status: 'unverified', detail: 'unknown pinout' });
		const check = result.unknowns.find((c) => c.label === CIRCUIT_LABELS.get(name))!;
		expect(check.earned).toBe(0);
		expect(result.rawScore).toBeCloseTo(baseline.rawScore - check.points);
		expect(result.blockers).toEqual([]);
	}
);

test('loss of a single source differs from no startup or unsafe overvoltage', () => {
	const fault = { status: 'failed', detail: 'startup' } as const;
	expect(change('regulator', fault).limit).toBe(LIMITS.fundamental);
	expect(change('regulator', { ...fault, impact: 'major' }).limit).toBe(LIMITS.major);
	expect(change('regulator', { ...fault, impact: 'catastrophic' }).limit).toBe(LIMITS.catastrophic);
	expect(change('rgbLed', fault).blockers).toEqual([]);
});

test('no credit for a missing connector review, no second charge for edge distance', () => {
	const missing = rubric(metrics, audited, undefined, board);
	const blocked = rubric(metrics, audited, { blocked: [{ ref: 'J1', reason: 'blocked' }] }, board);
	expect(missing.rawScore).toBeCloseTo(blocked.rawScore);
	expect(missing.status).toBe('unverified');
	expect(blocked.limit).toBe(LIMITS.major);
	expect(blocked.blockers).toHaveLength(1);
});

test('a BOM miss cannot earn PSRAM points, a heuristic power-path gate cannot overrule the pin audit', () => {
	const features = { ...metrics.features, psram: { status: 'needsReview' } };

	const gates = {
		...metrics.gates,
		powerPath: { status: 'failed' as const, reason: 'legacy heuristic' }
	};

	const result = rubric({ ...metrics, features, gates }, audited, review, board);
	expect(result.unknowns.map((c) => c.label)).toContain(CIRCUIT_LABELS.get('psram')!);
	expect(result.failed).toEqual([]);
});

test('missing layout evidence has no measured share', () => {
	const result = rubric(
		metrics,
		{ ...audited, routes: [], bypass: [], returnPaths: { usb: [], qspi: [], microSd: [] } },
		review,
		board
	);

	expect(result.unknowns.length).toBeGreaterThanOrEqual(5);
	expect(result.unknowns.every((check) => check.earned === 0)).toBe(true);
});
