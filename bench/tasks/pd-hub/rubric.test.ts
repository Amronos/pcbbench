import { expect, test } from 'bun:test';
import { parseBoard, runDirectory } from '../../board.ts';
import type { Check } from '../../rubric.ts';
import { copperRoutes } from './copper.ts';
import { powerPath } from './power.ts';
import { reviewChecks, reviewedBoard } from './review.ts';
import { taskChecks } from './rubric.ts';
import { thermal } from './thermal.ts';

const directory = runDirectory('pd-hub');

const submitted = async () =>
	parseBoard(await Bun.file(`${directory}/claude-code--opus-5.6/output/usbc_hub.kicad_pcb`).text());

const find = (checks: Check[], prefix: string) => checks.find((c) => c.label.startsWith(prefix))!;
const blockers = (checks: Check[]) => checks.filter((c) => c.severity && c.status === 'failed');

test('the reviewed submissions separate derating, lost charging and an open host link', async () => {
	let reviewed = 0;

	for (const path of new Bun.Glob('*/output/**/*.kicad_pcb').scanSync(directory)) {
		const board = parseBoard(await Bun.file(`${directory}/${path}`).text());
		const run = path.split('/')[0]!;
		const checks = taskChecks(board, `pd-hub/${run}`);
		expect(checks.reduce((sum, c) => sum + c.points, 0)).toBe(70);

		for (const c of checks) {
			expect(c.status).toBeDefined();

			if (c.status === 'unverified') expect(c.share).toBe(0);
		}

		const policy = find(checks, 'PD roles');

		if (run === 'sprocket--gpt-6.3-astra') {
			expect(find(checks, 'Hub boot')).toMatchObject({
				status: 'passed',
				detail: expect.stringContaining('VIA firmware')
			});
		}

		if (policy.status === 'unverified') continue;
		reviewed++;
		const power = find(checks, '100 W laptop');
		const control = find(checks, 'Voltage selection');
		expect(power.status).toBe(run.startsWith('codex') ? 'passed' : 'failed');
		expect(power.severity).toBeUndefined();
		expect(find(checks, 'Switched').status).toBe(
			run === 'backplane--gpt-6.3-astra' ? 'failed' : 'passed'
		);
		const capacity = find(checks, 'PD offer');

		if (run.endsWith('--opus-5.6')) {
			expect(policy.status).toBe('passed');
			expect(control.share).toBe(run.startsWith('claude-code') ? 0.6 : 1);
			expect(capacity.status).toBe(run.startsWith('claude-code') ? 'failed' : 'passed');

			if (!run.startsWith('claude-code')) expect(capacity.detail).toContain('75 W');
			expect(power.detail).toContain(run.startsWith('claude-code') ? 'entire input' : '95 W');
			expect(blockers(checks)).toEqual([]);
		} else {
			expect(policy.status).toBe(run.startsWith('backplane') ? 'failed' : 'passed');
			expect(capacity.status).toBe(run.startsWith('sprocket') ? 'passed' : 'failed');

			if (run.startsWith('sprocket')) expect(capacity.detail).toContain('J100');

			if (run.startsWith('codex')) {
				expect(power.detail).toContain('140 W');
				expect(capacity.detail).toContain('cannot read');
				expect(control.share).toBe(1);
			}

			if (run.startsWith('sprocket')) expect(control.share).toBe(0.6);
			expect(blockers(checks).some((c) => c.severity === 'fundamental')).toBe(
				run.startsWith('backplane')
			);
		}
	}

	expect(reviewed).toBe(6);
}, 60000);

test('a new board revision cannot inherit a source or firmware review', async () => {
	const board = await submitted();
	board.parts.find((p) => p.ref === 'R100')!.value = '0R';
	expect(
		reviewChecks(reviewedBoard(board, 'pd-hub/claude-code--opus-5.6')).every(
			(c) => c.status === 'unverified' && c.share === 0
		)
	).toBe(true);
});

test('an unrouted netlist earns no task points', async () => {
	const board = await submitted();
	board.copper.tracks = [];
	board.copper.vias = [];
	board.copper.zones = [];
	const checks = taskChecks(board);
	expect(checks.every((c) => c.share === 0)).toBe(true);
	expect(find(checks, 'Laptop USB-C Gen')).toMatchObject({
		severity: 'fundamental',
		status: 'failed'
	});
});

test('a cut on one port, a bad set resistor and an unsupported switch stay local', async () => {
	const board = await submitted();
	board.copper.tracks = board.copper.tracks.filter((t) => t.net !== 'DN1_RX_N');
	board.parts.find((p) => p.ref === 'R100')!.value = '0R';
	board.parts.find((p) => p.ref === 'U16')!.mpn = 'Unknown';
	const checks = taskChecks(board);
	expect(find(checks, 'Downstream USB-A 1 Gen')).toMatchObject({ share: 0, severity: 'major' });
	expect(find(checks, 'Downstream USB-A 1 independent').status).toBe('failed');
	expect(find(checks, 'Downstream USB-A 2 independent').status).toBe('unverified');
	expect(find(checks, 'Downstream USB-C 1 independent').share).toBe(1);
	expect(find(checks, 'Laptop USB-C Gen').share).toBe(1);
}, 15000);

test('swapping only the RX banks breaks both orientations even with four netlist pairs', async () => {
	const board = await submitted();
	const jack = board.parts.find((p) => p.ref === 'J3')!;

	for (const pad of jack.pads) {
		if (['A10', 'A11', 'B10', 'B11'].includes(pad.number))
			pad.number = (pad.number.startsWith('A') ? 'B' : 'A') + pad.number.slice(1);
	}

	const check = find(taskChecks(board), 'Downstream USB-C 1 Gen');
	expect(check.status).toBe('failed');
	expect(check.detail).toContain('different mux banks');
}, 15000);

test('a direct PD tie is unsafe, shared downstream VBUS loses independent protection', async () => {
	const board = await submitted();

	for (const pad of board.parts.find((p) => p.ref === 'J2')!.pads)
		if (pad.net === 'VBUS_IN') pad.net = 'VBUS_UP';
	board.parts.find((p) => p.ref === 'J6')!.pads.find((p) => p.number === '1')!.net =
		'/Downstream USB-A/VBUS_A1';
	const checks = taskChecks(board);
	expect(find(checks, 'Switched')).toMatchObject({ status: 'failed', severity: 'catastrophic' });
	expect(blockers(checks).filter((c) => c.label.includes('independent'))).toHaveLength(2);
}, 15000);

test('a 5 A shunt needs an adequate documented rating', async () => {
	const board = await submitted();
	const shunt = board.parts.find((p) => p.ref === 'R4')!;
	const charger = board.parts.find((p) => p.ref === 'J2')!;
	const host = board.parts.find((p) => p.ref === 'J1')!;
	const path = powerPath(board.parts, charger, host, copperRoutes(board));
	shunt.value = '10mΩ 0.2W';
	expect(thermal(board, path)).toMatchObject({
		status: 'failed',
		detail: expect.stringContaining('0.25 W')
	});
	shunt.value = '10mΩ';
	expect(thermal(board, path).status).toBe('unverified');
	shunt.value = '10mΩ 1W';
	expect(thermal(board, path).status).toBe('passed');
}, 15000);
