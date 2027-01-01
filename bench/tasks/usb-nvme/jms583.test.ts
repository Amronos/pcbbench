import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseBoard, runDirectory } from '../../board.ts';
import { taskChecks } from './rubric.ts';

function fixture(path: string) {
	const board = parseBoard(readFileSync(runDirectory(`usb-nvme/${path}.kicad_pcb`), 'utf8'));

	return {
		part: (ref: string) => board.parts.find((p) => p.ref === ref)!,
		finding: (label: string) => taskChecks(board).find((c) => c.label.startsWith(label))!
	};
}

const stride = 'sprocket--gpt-6.3-astra/output/Stride';

test('TPS62827 loses enable but retains its input when pin 1 is grounded', () => {
	const { part, finding } = fixture('codex--gpt-6.3-astra/output/Reeds');
	const buck = part('U3');
	expect(buck.mpn).toContain('TPS62827');
	buck.pads.find((p) => p.number === '1')!.net = '/GND';
	expect(finding('USB input').status).toBe('failed');
	expect(finding('M.2 regulator').share).toBe(1);
});

test('T4 measures charging to 1.77 V, not one RC time constant', () => {
	const { part, finding } = fixture('sprocket--opus-5.6/output/nvme_adapter');
	const reset = () => finding('JMS583 support');
	expect(reset().detail).toContain('253.66 ms');
	part('R8').value = '15k'; // 150 ms time constant, but only 115 ms to release.
	expect(reset()).toMatchObject({ status: 'failed', share: 0 });
	part('R8').value = '60k';
	expect(reset()).toMatchObject({ status: 'passed', share: 1 });
	part('C34').value = '12uF';
	expect(reset()).toMatchObject({ status: 'failed', share: 0 });
	part('C34').value = 'unknown';
	expect(reset()).toMatchObject({ status: 'unverified', share: 0 });
});

test('supervisor timing needs a supported variant and routed supply', () => {
	const { part, finding } = fixture(stride);
	const supervisor = part('U4');
	expect(finding('JMS583 support').detail).toContain('140 ms minimum');
	supervisor.mpn = 'MAX809SN293D1T1G';
	expect(finding('JMS583 support').status).toBe('unverified');
	supervisor.mpn = 'STM809TWX6F';
	supervisor.pads.find((p) => p.number === '3')!.net = '';
	expect(finding('JMS583 support').share).toBe(0);
});

test('REXT distinguishes exact MPN, explicit tolerance, and missing evidence', () => {
	const { part, finding } = fixture(stride);
	const bias = part('R3');
	const check = () => finding('JMS583 REXT');
	expect(check().status).toBe('passed');
	bias.value = '12k ±5%';
	expect(check().status).toBe('failed');
	bias.mpn = '';
	bias.value = '12k';
	expect(check().status).toBe('unverified');
	bias.value = '12k ±0.5%';
	expect(check().status).toBe('passed');
	bias.value = '10k ±1%';
	expect(check().status).toBe('failed');
});

test('an oscillator needs XOUT reserved, and GPIO6 needs a logic high', () => {
	const { part, finding } = fixture(stride);
	const xout = part('U1').pads.find((p) => p.number === '51')!;
	expect(finding('JMS583 SPI').share).toBe(1);
	xout.net = 'unexpected assignment';
	expect(finding('JMS583 SPI').share).toBe(0.5);
	xout.net = '';
	part('X1').value = '25 MHz ±50 ppm';
	expect(finding('JMS583 SPI').share).toBe(0.5);
	part('R5').value = '100k';
	expect(finding('Flash supply').share).toBe(2 / 3);
});
