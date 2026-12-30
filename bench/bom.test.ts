import { BunServices } from '@effect/platform-bun';
import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { parseSheet, readBom, splitRefs } from './bom.ts';

test('expands reference ranges', () => {
	expect(splitRefs('C1-C4,C13, C18-C19')).toEqual(['C1', 'C2', 'C3', 'C4', 'C13', 'C18', 'C19']);
});

test('reads a sheet with inline strings, numbers and skipped cells', () => {
	const sheet = `<sheetData>
	<row r="1">
		<c r="A1" t="inlineStr"><is><t>*Designator</t></is></c>
		<c r="B1" s="1"/>
		<c r="C1" t="inlineStr"><is><t>*Qty</t></is></c>
	</row>
	<row r="2">
		<c r="A2" t="inlineStr"><is><t xml:space="preserve">R1 &amp; R2 </t></is></c>
		<c r="C2" t="n"><v>2</v></c>
	</row>
</sheetData>`;

	expect(parseSheet(sheet)).toEqual([
		['*Designator', '', '*Qty'],
		['R1 & R2', '', '2']
	]);
});

test('finds the header below a title row', async () => {
	const path = `${mkdtempSync(`${tmpdir()}/bom-`)}/bom.csv`;

	writeFileSync(
		path,
		'Bill of materials (quantities per board)\n*Designator,*Qty,*Mfg Part #\nR1 R2,2,ABC-1\n'
	);

	const { lines } = await Effect.runPromise(readBom(path).pipe(Effect.provide(BunServices.layer)));

	expect(lines).toMatchObject([{ refs: 'R1 R2', qty: 2, mpn: 'ABC-1', fitted: true }]);
});
