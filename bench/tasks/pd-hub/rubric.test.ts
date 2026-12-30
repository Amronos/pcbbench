import { expect, test } from 'bun:test';
import { parseBoard, runDirectory } from '../../board.ts';
import { taskChecks } from './rubric.ts';

const directory = runDirectory('pd-hub');

test('the six submitted boards exercise both mux topologies, PD paths and partial routing', async () => {
	const scores = [];

	for (const path of new Bun.Glob('*/output/**/*.kicad_pcb').scanSync(directory)) {
		const board = parseBoard(await Bun.file(`${directory}/${path}`).text());
		const checks = taskChecks(board);

		expect(checks.reduce((sum, check) => sum + check.points, 0)).toBe(60);

		for (const check of checks) {
			expect(check.share).toBeGreaterThanOrEqual(0);
			expect(check.share).toBeLessThanOrEqual(1);
		}

		scores.push(checks.reduce((sum, check) => sum + check.points * check.share, 0));
	}

	expect(scores.length).toBeGreaterThanOrEqual(6);
	expect(new Set(scores).size).toBeGreaterThanOrEqual(3);
}, 30_000);

test('missing parts and copper cost only the corresponding evidence', async () => {
	const board = parseBoard(
		await Bun.file(`${directory}/claude-code--opus-5.6/output/usbc_hub.kicad_pcb`).text()
	);

	const score = () => taskChecks(board).reduce((sum, check) => sum + check.points * check.share, 0);

	expect(score()).toBe(60);
	board.copper.tracks = [];
	expect(score()).toBe(52);
	board.parts = board.parts.filter((p) => p.ref !== 'U15');
	expect(score()).toBe(50);
	board.parts = board.parts.filter((p) => p.ref !== 'Q1');
	expect(score()).toBe(44);
	board.parts = [];
	expect(score()).toBe(0);
});
