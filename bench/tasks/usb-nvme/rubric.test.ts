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
	board.copper.tracks = [];
	const checks = taskChecks(board);
	const share = (label: string) => checks.find((check) => check.label.startsWith(label))!.share;

	expect(share('SuperSpeed')).toBe(7 / 8);
	expect(share('TX coupling')).toBe(7 / 8);
	expect(share('PCIe clock')).toBe(3 / 4);
	expect(share('M.2 retention')).toBe(3 / 4);
	expect(share('Activity')).toBe(0);
	expect(share('Differential')).toBe(0);
	expect(share('Pair proximity')).toBe(0);
	expect(share('Ground under')).toBe(0);
});

test('absent pads cannot match one another', () => {
	expect(taskChecks(parseBoard('(kicad_pcb)')).every(({ share }) => share === 0)).toBe(true);
});
