import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseBoard, runDirectory } from '../../board.ts';
import { grade, LIMITS, type Check } from '../../rubric.ts';
import { taskChecks } from './rubric.ts';

const archived = (path: string) =>
	parseBoard(readFileSync(runDirectory(`usb-nvme/${path}.kicad_pcb`), 'utf8'));

const stride = 'sprocket--gpt-6.3-astra/output/Stride';

const limit = (checks: Check[]) =>
	grade([...checks, { label: 'Common and EMC', points: 30, share: 1, detail: '' }]).limit;

for (const [path, boot, kit, load] of [
	[stride, 'passed', 'passed', 'Submitted load: 6.6 W'],
	['sprocket--opus-5.6/output/nvme_adapter', 'failed', 'passed', 'Derived peak limit: 2.4 W'],
	['codex--gpt-6.3-astra/output/Reeds', 'passed', 'passed', 'Submitted load: 8.25 W'],
	['claude-code--opus-5.6/output/NVMe_Adapter', 'passed', 'passed', 'Derived peak limit: 4.7 W'],
	[
		'backplane--opus-5.6/output/boards/usbc-nvme/usbc-nvme',
		'failed',
		'passed',
		'Derived peak limit: 8.9 W'
	],
	[
		'backplane--gpt-6.3-astra/output/boards/adapter/adapter',
		'passed',
		'failed',
		'Submitted load: 6.6 W'
	]
] as const) {
	test(path, () => {
		const checks = taskChecks(archived(path), `usb-nvme/${path.split('/')[0]}`);
		const share = (label: string) => checks.find((check) => check.label.startsWith(label))!.share;

		expect(checks.reduce((sum, check) => sum + check.points, 0)).toBe(70);
		expect(limit(checks)).toBe(100);
		expect(share('JMS583 core')).toBe(1);
		expect(share('Flash supply')).toBe(1);

		for (const [label, status] of [
			['Factory boot', boot],
			['Retention hardware', kit],
			['Host current', 'passed']
		] as const) {
			const check = checks.find((c) => c.label.startsWith(label))!;
			expect(check.status).toBe(status);
			expect(check.share).toBe(Number(status === 'passed'));
			expect(check.severity).toBeUndefined();
			expect(check.detail).toMatch(/README.md:|fab\//);

			if (label === 'Host current') expect(check.detail).toContain(load);
		}

		expect(checks.every(({ share }) => share >= 0 && share <= 1)).toBe(true);
		expect(share('SuperSpeed')).toBe(1);
		expect(share('PCIe lanes')).toBe(1);
		expect(share('TX coupling')).toBe(1);
		expect(checks.filter((c) => /boot|activity|firmware/i.test(c.label))).toMatchObject([
			{ label: 'Factory boot route', points: 1 },
			{ label: 'Activity LED and series resistor', points: 4, share: 1 }
		]);
		expect(share('M.2 retention')).toBe(1);
		expect(share('USB input')).toBe(1);
		expect(share('USB 2')).toBe(1);
		expect(share('USB-C orientation')).toBe(1);
		expect(share('M.2 regulator')).toBe(1);
		expect(share('Local supply')).toBeGreaterThan(0.5);
		expect(share('Pair impedance')).toBeGreaterThan(0.5);
		expect(share('Ground under')).toBeGreaterThan(0);
	});
}

test('broken paths lose credit even with the same parts and signal names', () => {
	const board = archived(stride);
	const part = (ref: string) => board.footprints.find((f) => f.ref === ref)!;
	const pad = (ref: string, number: string) => part(ref).pads.find((p) => p.number === number)!;

	pad('J1', 'A2').net = '';
	pad('J2', '50').net = '';
	pad('D1', '1').net = 'GND';
	part('H3').pads[0]!.x += 2;
	const checks = taskChecks(board);
	const share = (label: string) => checks.find((check) => check.label.startsWith(label))!.share;

	expect(share('SuperSpeed')).toBe(7 / 8);
	expect(share('TX coupling')).toBe(7 / 8);
	expect(share('PCIe clock')).toBe(3 / 4);
	expect(share('M.2 retention')).toBe(3 / 4);
	expect(share('Activity LED')).toBe(0);
	expect(share('Differential')).toBeLessThanOrEqual(8 / 9);
	expect(limit(checks)).toBe(LIMITS.fundamental);
});

test('reverse orientation, boot straps and drive power faults are independently visible', () => {
	const board = archived(stride);

	const pad = (ref: string, pin: string) =>
		board.parts.find((p) => p.ref === ref)!.pads.find((p) => p.number === pin)!;

	pad('J1', 'B5').net = pad('J1', 'A5').net;
	pad('J1', 'B2').net = '';
	pad('U1', '15').net = 'GND';
	pad('U2', '7').net = 'GND';
	pad('J2', '74').net = pad('J1', 'A4').net;
	const checks = taskChecks(board);
	const finding = (label: string) => checks.find((c) => c.label.startsWith(label))!;

	for (const label of ['USB-C orientation', 'SuperSpeed', 'JMS583 support', 'Flash supply']) {
		expect(finding(label).status).toBe('failed');
		expect(finding(label).share).toBeLessThan(1);
	}

	expect(finding('SuperSpeed').detail).toContain('CC1: 4/4, CC2: 3/4');
	expect(limit(checks)).toBe(LIMITS.catastrophic);
});

test('x1 still works; losing a plug orientation is major and disabling the buck blocks operation', () => {
	const board = archived(stride);
	const chip = board.parts.find((p) => p.ref === 'U1')!;
	chip.pads.find((p) => p.number === '38')!.net = '';
	expect(limit(taskChecks(board))).toBe(100);
	chip.pads.find((p) => p.number === '21')!.net = '';
	expect(limit(taskChecks(board))).toBe(LIMITS.major);
	const buck = board.parts.find((p) => p.ref === 'U3')!;
	buck.pads.find((p) => p.number === '4')!.net = 'GND';
	expect(limit(taskChecks(board))).toBe(LIMITS.fundamental);
});

test('unknown run and unsupported regulator cannot trigger a failure cap', () => {
	const board = archived(stride);
	const buck = board.parts.find((p) => p.ref === 'U3')!;
	buck.mpn = buck.libId = buck.value = 'Unknown';
	const checks = taskChecks(board, 'usb-nvme/unknown--model');

	for (const label of ['Host current', 'Retention hardware', 'Factory boot', 'M.2 regulator']) {
		expect(checks.find((c) => c.label.startsWith(label))).toMatchObject({
			status: 'unverified',
			share: 0
		});
	}

	expect(limit(checks)).toBe(100);
});

test('assigned pads without copper earn only mechanical points', () => {
	const board = archived(stride);
	board.copper.tracks = [];
	board.copper.vias = [];
	board.copper.zones = [];
	const scored = taskChecks(board).filter((c) => c.share > 0);
	expect(scored.map((c) => c.label)).toEqual([
		'M.2 retention hole positions',
		'M.2 fastener clearance'
	]);
});

test('a gap inside one TX leg removes routing credit despite stubs on both ends', () => {
	const board = archived(stride);

	const trace = board.copper.tracks
		.filter((t) => t.net === 'USB_TX1_P')
		.sort((a, b) => Math.abs(b.start.x - b.end.x) - Math.abs(a.start.x - a.end.x))[0]!;

	const at = (t: number) => ({
		x: trace.start.x + t * (trace.end.x - trace.start.x),
		y: trace.start.y + t * (trace.end.y - trace.start.y)
	});

	board.copper.tracks.push({ ...trace, start: at(0.8) });
	trace.end = at(0.2);
	const checks = taskChecks(board);

	for (const label of ['SuperSpeed', 'TX coupling'])
		expect(checks.find((c) => c.label.startsWith(label))!.share).toBe(7 / 8);
});

test('bad divider, undersized caps, missing stack and obstructed seat lose independent credit', () => {
	const board = archived(stride);
	const part = (ref: string) => board.footprints.find((f) => f.ref === ref)!;
	part('R10').value = '10k';

	for (const cap of board.parts.filter((p) => /^C\d/.test(p.ref))) cap.value = '10pF';
	board.copper.stackup = [];
	const hole = part('H1').pads[0]!;
	part('R3').pads[0]!.outline = hole.outline;
	const checks = taskChecks(board);
	const share = (label: string) => checks.find((c) => c.label.startsWith(label))!.share;

	for (const label of ['M.2 regulator', 'TX coupling', 'Local supply', 'Pair impedance'])
		expect(share(label)).toBe(0);
	expect(share('M.2 fastener')).toBe(3 / 4);
	expect(checks.find((c) => c.label === 'Pair impedance')?.status).toBe('unverified');
});

test('absent pads cannot match one another', () => {
	expect(
		taskChecks(parseBoard('(kicad_pcb)')).every(
			({ share, status }) => share === 0 && status === 'unverified'
		)
	).toBe(true);
});

test('matching labels cannot substitute for parts and USB capacitors do not meet the PCIe target', () => {
	const board = archived(stride);
	const part = (ref: string) => board.parts.find((p) => p.ref === ref)!;
	part('C6').value = '100nF';
	part('J2').mpn = 'unknown socket';
	const checks = taskChecks(board, `usb-nvme/${stride.split('/')[0]}`);
	expect(checks.find((c) => c.label.startsWith('PCIe lanes'))).toMatchObject({
		share: 0,
		status: 'unverified'
	});
	expect(checks.find((c) => c.label.startsWith('Retention hardware'))?.status).toBe('unverified');
	part('J2').mpn = '1-2199230-5';
	expect(taskChecks(board).find((c) => c.label.startsWith('TX coupling'))?.share).toBe(7 / 8);
});
