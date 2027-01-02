import { expect, test } from 'bun:test';
import { parseBoard, runDirectory } from '../../board.ts';
import { budget, passThrough } from './review.ts';
import { taskChecks } from './rubric.ts';

test('140 W and 240 W sources add no usable pass-through mode above 20 V', () => {
	for (const profiles of [
		[20, 28],
		[20, 28, 36, 48]
	]) {
		expect(passThrough(profiles).offerW).toBe(95);
	}
});

const supply = { inputW: 140, offerW: 100, shared: true, reserveW: 5, source: 'fixture' } as const;

test('shared EPR margin depends on loaded voltage, conversion and cable current', () => {
	const localW = (18.4 + 6) / 0.9;
	const pathLossW = 101 / 0.94 - 100;
	const loaded = { ...supply, localW, pathLossW };
	expect(budget({ ...supply, localW }).status).toBe('unverified');
	expect(budget({ ...loaded, inputW: 27 * 5 }).status).toBe('passed');
	expect(budget({ ...loaded, inputW: 26.8 * 5 }).status).toBe('failed');
	expect(budget({ ...loaded, offerW: 20 * 3 }).status).toBe('failed');
});

test('auxiliary watts cover peripherals but cannot recover pass switch losses', () => {
	const aux = {
		...supply,
		shared: false,
		auxiliaryW: 40,
		reserveW: 0,
		localW: 24,
		pathLossW: 5 ** 2 * 0.028
	} as const;

	expect(budget({ ...aux, inputW: 100 }).status).toBe('failed');
	expect(budget({ ...aux, inputW: 101 }).status).toBe('passed');
	expect(budget({ ...aux, auxiliaryW: 20 }).status).toBe('failed');
});

test('a pulled-down enable without its driver fails the switched path', async () => {
	const path = `${runDirectory('pd-hub')}/sprocket--gpt-6.3-astra/output/Horizon.kicad_pcb`;
	const board = parseBoard(await Bun.file(path).text());
	board.parts = board.parts.filter((p) => p.ref !== 'U300');
	expect(taskChecks(board).find((c) => c.label.startsWith('Switched'))).toMatchObject({
		status: 'failed',
		severity: 'major'
	});
}, 15000);
