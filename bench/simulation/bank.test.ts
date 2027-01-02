import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { parseFootprints } from '../board.ts';
import { bank } from './bank.ts';

const pad = (pin: number, net: string) => `(pad "${pin}" smd rect (net "${net}"))`;

function fixture(value: string) {
	return parseFootprints(`(kicad_pcb (version 20260101)
 (footprint "socket" (property "Reference" "J2") ${pad(3, 'return')}
 ${[2, 4, 12, 14, 16, 18, 70, 72, 74].map((n) => pad(n, 'ssd')).join(' ')})
 (footprint "cap" (property "Reference" "C2") (property "Value" "${value}")
 ${pad(1, 'return')} ${pad(2, 'ssd')})
 (footprint "cap" (property "Reference" "C1") (property "Value" "100n")
 ${pad(1, 'ssd')} ${pad(2, 'return')})
 (footprint "cap" (property "Reference" "C3") (property "Value" "22uF")
 (attr smd dnp) ${pad(1, 'ssd')} ${pad(2, 'return')})
 (footprint "cap" (property "Reference" "C4") (property "Value" "120p")
 ${pad(1, 'ssd')} ${pad(2, 'feedback')}))`);
}

test('counts only populated bypass capacitors across the socket nets', () => {
	expect(Effect.runSync(bank(fixture('4.7 µF')))).toEqual([
		{ ref: 'C1', uF: 0.1 },
		{ ref: 'C2', uF: 4.7 }
	]);
});

test('identifies the capacitor whose value contains a SPICE directive', () => {
	expect(() => Effect.runSync(bank(fixture('22uF\n.include bad')))).toThrow(
		'Unsupported capacitor C2'
	);
});

test('rejects duplicate populated sockets', () => {
	const parts = fixture('4.7u');
	expect(() => Effect.runSync(bank([...parts, ...parts]))).toThrow(
		'Expected one populated J2 socket'
	);
});
