import { expect, test } from 'bun:test';
import { parseBoard, runDirectory } from '../../board.ts';
import { converterFaults } from './converters.ts';

const directory = runDirectory('pd-hub');

test('all submitted converters accept their straps and detect a grounded feedback pin', async () => {
	let checked = 0;

	for (const path of new Bun.Glob('*/output/**/*.kicad_pcb').scanSync(directory)) {
		const board = parseBoard(await Bun.file(`${directory}/${path}`).text());
		expect(converterFaults(board)).toEqual([]);

		for (const ic of board.parts) {
			if (!/^(?:TPS(?:56|62|55)|TLV62|LM61|LM76)/.test(ic.mpn || ic.value)) continue;
			const fb = ic.pads.find((p) => /FB/.test(p.net))!;
			const original = fb.net;
			fb.net = 'GND';
			expect(converterFaults(board)).toEqual([
				expect.stringContaining(`${ic.ref}.${fb.number} (${ic.mpn || ic.value} FB) is grounded`)
			]);
			fb.net = original;
			checked++;
		}
	}

	expect(checked).toBe(18);
}, 60000);

test('floating enable is valid on RPA but not DLC, and RPA NC must float', async () => {
	const path = `${directory}/backplane--opus-5.6/output/boards/usbc-hub/usbc-hub.kicad_pcb`;
	const board = parseBoard(await Bun.file(path).text());

	const pad = (ref: string, pin: string) =>
		board.parts.find((ic) => ic.ref === ref)!.pads.find((p) => p.number === pin)!;

	pad('U15', '3').net = '';
	expect(converterFaults(board)).toEqual([]);
	pad('U15', '1').net = pad('U14', '1').net;
	pad('U14', '5').net = 'GND';
	expect(converterFaults(board)).toEqual([
		expect.stringContaining('U14.5 (TPS56637RPAR NC) must float'),
		expect.stringContaining('U15.1 (TPS62822DLCR EN) is open')
	]);
});

test('each buck-boost bootstrap capacitor must return to its own switch node', async () => {
	const path = `${directory}/sprocket--opus-5.6/output/usb-c-hub.kicad_pcb`;
	const board = parseBoard(await Bun.file(path).text());
	const cap = board.parts.find((p) => p.ref === 'C415')!;
	cap.pads.find((p) => p.net === 'BB_SW1')!.net = 'BB_SW2';
	expect(converterFaults(board)).toEqual([expect.stringContaining('BOOT1 capacitor')]);
});
