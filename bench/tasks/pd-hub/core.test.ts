import { expect, test } from 'bun:test';
import { parseBoard, runDirectory, type Board } from '../../board.ts';
import { copperRoutes } from './copper.ts';
import { core } from './core.ts';

const directory = runDirectory('pd-hub');
const read = async (path: string) => parseBoard(await Bun.file(`${directory}/${path}`).text());

function startup(board: Board) {
	const hub = board.parts.find((p) => /^(USB7206C|VL822)/.test(p.value));

	return core(board.parts, hub, copperRoutes(board)).checks;
}

test('score the six submitted hub controllers from copper and components', async () => {
	let count = 0;

	for (const path of new Bun.Glob('*/output/**/*.kicad_pcb').scanSync(directory)) {
		const checks = startup(await read(path));
		expect(checks.map((c) => c.points)).toEqual([2, 2, 2, 2, 2]);

		if (path.startsWith('backplane--gpt')) {
			expect(checks.map((c) => c.status)).toEqual([
				'failed',
				'failed',
				'passed',
				'failed',
				'failed'
			]);

			for (const [index, net] of ['+1V05', '+3V3', '/XI', '/RESET#', '/VBUSDET'].entries()) {
				expect(checks[index]!.detail).toContain(net);
			}

			for (const net of ['/SPISI', '/SPICK', '/SPISO', '/SPICS'])
				expect(checks[4]!.detail).toContain(net);
		} else if (path.startsWith('sprocket--gpt')) {
			expect(checks.slice(0, 4).every((c) => c.status === 'passed')).toBe(true);
			expect(checks[4]).toMatchObject({
				status: 'unverified',
				share: 0,
				detail: expect.stringContaining('SPI routed to U2')
			});
		} else {
			expect(checks.every((c) => c.status === 'passed')).toBe(true);
			expect(checks[1]!.detail).toContain('8 supply pins');
		}

		count++;
	}

	expect(count).toBe(6);
}, 60000);

test('an open SPI clock is a wiring failure even without a verified VIA image', async () => {
	const board = await read('sprocket--gpt-6.3-astra/output/Horizon.kicad_pcb');
	board.copper.tracks = board.copper.tracks.filter((t) => t.net !== 'HUB_SCK');
	expect(startup(board)[4]).toMatchObject({
		status: 'failed',
		severity: 'fundamental',
		detail: expect.stringContaining('HUB_SCK')
	});
}, 15000);

test('USB7206C requires normal test pulls and a 25 MHz reference', async () => {
	const board = await read('codex--gpt-6.3-astra/output/Rill.kicad_pcb');
	board.parts.find((p) => p.ref === 'R7')!.value = '100k';
	board.parts.find((p) => p.ref === 'Y1')!.mpn = 'ASE-125.000MHZ-LC-T';
	expect(startup(board).map((c) => c.status)).toEqual([
		'passed',
		'passed',
		'unverified',
		'passed',
		'unverified'
	]);
}, 15000);
