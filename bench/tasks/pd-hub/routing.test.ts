import { expect, test } from 'bun:test';
import { parseBoard, runDirectory } from '../../board.ts';
import { copperRoutes } from './copper.ts';
import { taskChecks } from './rubric.ts';

const output = `${runDirectory('pd-hub')}/backplane--gpt-6.3-astra/output`;
const draft = async () => parseBoard(await Bun.file(`${output}/boards/hub/hub.kicad_pcb`).text());

test('the unfinished hub fails the checks that require its missing copper', async () => {
	const board = await draft();
	const checks = taskChecks(board);
	const geometry = checks.filter((c) => c.label.endsWith('differential geometry'));
	expect(geometry).toHaveLength(5);

	for (const check of geometry) {
		expect(check).toMatchObject({ status: 'failed', share: 0 });
		expect(check.severity).toBeUndefined();
	}

	expect(checks.find((c) => c.label === 'Input PD CC wiring')).toMatchObject({
		status: 'failed',
		detail: expect.stringContaining('CC5_2')
	});
	expect(checks.find((c) => c.label.startsWith('PD copper'))).toMatchObject({
		status: 'failed',
		share: 0,
		detail: expect.stringContaining('VBUS5')
	});
});

test('a partial trace does not repair an open or invalidate an unrelated route', async () => {
	const board = await draft();
	const routes = copperRoutes(board);
	expect(routes.connected('CC5_1')).toBe(true);
	expect(routes.open('CC5_2')).toBe(true);
	const stub = board.copper.tracks.find((t) => t.net === 'CC5_1');
	expect(stub).toBeDefined();
	board.copper.tracks = board.copper.tracks.filter((t) => t.net !== 'CC5_1' || t === stub);
	const cut = copperRoutes(board);
	expect(cut.open('CC5_1')).toBe(true);
	expect(cut.connected('/XI')).toBe(true);
});

test('a detached track leaves the pads connected but prevents geometry measurement', async () => {
	const board = await draft();
	const track = board.copper.tracks.find((t) => t.net === '/XI')!;
	expect(copperRoutes(board).route('/XI').status).toBe('routed');
	board.copper.tracks.push({ ...track, start: { x: -10, y: -10 }, end: { x: -9, y: -10 } });
	const routes = copperRoutes(board);
	expect(routes.connected('/XI')).toBe(true);
	expect(routes.route('/XI').status).toBe('connected');
});
