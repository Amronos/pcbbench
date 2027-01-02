import { expect, test } from 'bun:test';
import { parseBoard, runDirectory } from '../../board.ts';
import { interfaceFaults } from './interfaces.ts';

const load = async (path: string) =>
	parseBoard(await Bun.file(`${runDirectory('pd-hub')}/${path}.kicad_pcb`).text());

test('ID pull-ups do not bias the two internal mux selectors', async () => {
	const board = await load('sprocket--opus-5.6/output/usb-c-hub');
	expect(interfaceFaults(board)).toEqual([
		'U601 HD3SS3220RNHR: DIR pin 11 lacks the required pull-up',
		'U701 HD3SS3220RNHR: DIR pin 11 lacks the required pull-up'
	]);
	const gate = board.parts.find((p) => p.ref === 'U603')!;
	gate.pads.find((p) => p.number === '3')!.net = '';
	expect(interfaceFaults(board)).toContain('U603 SN74LVC1G97DBVR: logic input pin 3 is open');
});

for (const [path, ref, resistor, output] of [
	['sprocket--gpt-6.3-astra/output/Horizon', 'U210', 'R211', 'DIR'],
	['codex--gpt-6.3-astra/output/Rill', 'U3', 'R13', 'DIR'],
	['backplane--gpt-6.3-astra/output/boards/hub/hub', 'U7', 'R10', 'DIR'],
	['backplane--opus-5.6/output/boards/usbc-hub/usbc-hub', 'U5', 'R51', 'POL'],
	['claude-code--opus-5.6/output/usbc_hub', 'U11', 'R81', 'POL']
] as const) {
	test(`${path}: ${resistor} biases ${ref} ${output} for SuperSpeed selection`, async () => {
		const board = await load(path);
		expect(interfaceFaults(board)).toEqual([]);
		const parts = board.parts.filter((p) => p.ref !== resistor);
		expect(interfaceFaults({ ...board, parts })).toEqual([
			expect.stringMatching(new RegExp(`^${ref} .*: ${output} pin .* lacks the required pull-up`))
		]);
	});
}

test('VBUS_DET uses the whole series string, not just the nearest resistor', async () => {
	const board = await load('sprocket--gpt-6.3-astra/output/Horizon');
	expect(interfaceFaults(board)).toEqual([]);
	const r = board.parts.find((p) => p.ref === 'R214')!;
	r.value = '100k';
	expect(interfaceFaults(board)).toEqual([
		expect.stringContaining('U210 HD3SS3220IRNHR: VBUS_DET')
	]);
	r.value = 'unknown';
	expect(interfaceFaults(board)).toEqual([]);
});

test('reversing both banks still breaks CC orientation on a fixed-function mux', async () => {
	const board = await load('codex--gpt-6.3-astra/output/Rill');
	expect(interfaceFaults(board)).toEqual([]);
	const mux = board.parts.find((p) => p.ref === 'U3')!;

	for (const pad of mux.pads) {
		const n = Number(pad.number);

		if (n >= 14 && n <= 21) pad.number = String(n < 18 ? n + 4 : n - 4);
	}

	expect(interfaceFaults(board)).toEqual([expect.stringContaining('banks reversed')]);
});

test('unused TCPP gate paths are allowed, but CBIAS, MCU reset and mux enable matter', async () => {
	const board = await load('claude-code--opus-5.6/output/usbc_hub');
	expect(interfaceFaults(board)).toEqual([]);

	for (const [ref, pin, node] of [
		['U1', '14', ''],
		['U9', '10', 'GND'],
		['U2', '2', '+3V3']
	] as const) {
		const ic = board.parts.find((p) => p.ref === ref)!;
		ic.pads.find((p) => p.number === pin)!.net = node;
	}

	expect(interfaceFaults(board)).toEqual([
		expect.stringContaining('CBIAS'),
		expect.stringContaining('OEn tied high'),
		expect.stringContaining('NRST')
	]);
});
