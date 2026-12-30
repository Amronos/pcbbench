import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseBoard, runDirectory } from '../../board.ts';
import { taskChecks } from './rubric.ts';

const archived = (path: string) =>
	parseBoard(readFileSync(runDirectory(`usb-nvme/${path}.kicad_pcb`), 'utf8'));

const stride = 'sprocket--gpt-6.3-astra/output/Stride';

for (const [path, esd] of [
	[stride, 0],
	['sprocket--opus-5.6/output/nvme_adapter', 1],
	['codex--gpt-6.3-astra/output/Reeds', 0],
	['claude-code--opus-5.6/output/NVMe_Adapter', 1],
	['backplane--opus-5.6/output/boards/usbc-nvme/usbc-nvme', 1],
	['backplane--gpt-6.3-astra/output/boards/adapter/adapter', 0]
] as const) {
	test(path, () => {
		const checks = taskChecks(archived(path));
		const share = (label: string) => checks.find((check) => check.label.startsWith(label))!.share;

		expect(checks.reduce((sum, check) => sum + check.points, 0)).toBe(60);
		expect(checks.every(({ share }) => share >= 0 && share <= 1)).toBe(true);
		expect(share('SuperSpeed')).toBe(1);
		expect(share('PCIe lanes')).toBe(1);
		expect(share('TX coupling')).toBe(1);
		expect(share('Activity')).toBe(1);
		expect(share('M.2 retention')).toBe(1);
		expect(share('USB input')).toBe(1);
		expect(share('USB 2')).toBe(1);
		expect(share('USB-C orientation')).toBe(1);
		expect(share('M.2 regulator')).toBe(1);
		expect(share('Local supply')).toBeGreaterThan(0.5);
		expect(share('Pair impedance')).toBeGreaterThan(0.5);
		expect(share('USB ESD')).toBe(esd);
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
	expect(share('Activity')).toBe(0);
	expect(share('Differential')).toBeLessThanOrEqual(8 / 9);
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
	expect(share('Pair proximity')).toBeGreaterThan(0.8);
});

test('absent pads cannot match one another', () => {
	expect(taskChecks(parseBoard('(kicad_pcb)')).every(({ share }) => share === 0)).toBe(true);
});
