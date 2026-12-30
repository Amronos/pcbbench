import { expect, test } from 'bun:test';
import { parseBoard, runDirectory } from '../../board.ts';
import { copperRoutes } from './copper.ts';
import { powerPath } from './power.ts';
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

test('an unrouted netlist earns no task points', async () => {
	const board = parseBoard(
		await Bun.file(`${directory}/claude-code--opus-5.6/output/usbc_hub.kicad_pcb`).text()
	);

	board.copper.tracks = [];
	board.copper.vias = [];
	board.copper.zones = [];
	expect(taskChecks(board).every((check) => check.share === 0)).toBe(true);
});

test('a mid-route cut, open gate and incorrect resistor lose distinct evidence', async () => {
	const board = parseBoard(
		await Bun.file(`${directory}/claude-code--opus-5.6/output/usbc_hub.kicad_pcb`).text()
	);

	const line = board.copper.tracks.filter((t) => t.net === 'DN1_RX_N');

	const longest = line.sort(
		(a, b) =>
			Math.hypot(b.end.x - b.start.x, b.end.y - b.start.y) -
			Math.hypot(a.end.x - a.start.x, a.end.y - a.start.y)
	)[0]!;

	const at = (t: number) => ({
		x: longest.start.x + t * (longest.end.x - longest.start.x),
		y: longest.start.y + t * (longest.end.y - longest.start.y)
	});

	board.copper.tracks = board.copper.tracks.filter(
		(t) => t !== longest && t.net !== '/Power input/SNK_GATE'
	);
	board.copper.tracks.push({ ...longest, end: at(0.35) }, { ...longest, start: at(0.65) });
	board.parts.find((p) => p.ref === 'R100')!.value = '0R';
	board.parts.find((p) => p.ref === 'R44')!.value = '100k';
	const checks = taskChecks(board);
	const share = (prefix: string) => checks.find((c) => c.label.startsWith(prefix))!.share;
	expect(share('Continuous SuperSpeed')).toBe(15 / 16);
	expect(share('SuperSpeed P/N')).toBe(15 / 16);
	expect(share('Switched charger')).toBe(0);
	expect(share('PD trunk')).toBe(0);
	expect(share('PD voltage')).toBe(0.5);
	expect(share('Separate downstream')).toBe(1);
	expect(share('Downstream current-limit settings')).toBe(0.75);
}, 15000);

test('the PD trunk needs real layer transitions, wide copper and redundant vias', () => {
	const board = parseBoard(`(kicad_pcb
		(footprint "port" (at 0 0) (property "Reference" "J1") (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net "IN")))
		(footprint "port" (at 20 0) (property "Reference" "J2") (pad "1" smd rect (at 0 0) (size 1 1) (layers "B.Cu") (net "OUT")))
		(footprint "switch" (at 10 0) (property "Reference" "U1") (property "Value" "TPS65987")
			(pad "11" smd rect (at -1 0) (size 1 1) (layers "B.Cu") (net "IN"))
			(pad "13" smd rect (at 1 0) (size 1 1) (layers "B.Cu") (net "OUT")))
		(segment (start 0 0) (end 5 0) (width 1) (layer "F.Cu") (net "IN"))
		(segment (start 4 0) (end 9 0) (width 1) (layer "B.Cu") (net "IN"))
		(segment (start 11 0) (end 20 0) (width 0.15) (layer "B.Cu") (net "OUT")))`);

	const path = () => powerPath(board.parts, board.parts[0]!, board.parts[1]!, copperRoutes(board));
	expect(path()).toBeUndefined();
	board.copper.vias.push({ x: 4, y: 0, size: 0.5, net: 'IN' });
	expect(path()).toMatchObject({ wide: false, redundant: false });
	board.copper.vias.push({ x: 5, y: 0, size: 0.5, net: 'IN' });
	expect(path()).toMatchObject({ wide: false, redundant: true });
	board.copper.tracks[2]!.width = 1;
	expect(path()).toMatchObject({ wide: true, redundant: true });
});
