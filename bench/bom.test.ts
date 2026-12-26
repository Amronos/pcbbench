import { expect, test } from 'bun:test';
import { parseSheet } from './bom.ts';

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
