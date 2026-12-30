import { Effect, FileSystem, Schema } from 'effect';
import { ChildProcess } from 'effect/process';
import { run } from './command.ts';

export type BomLine = { refs: string; qty: number; mpn: string; fitted: boolean; row: string[] };

export const parseCsv = (text: string) =>
	text
		.replace(/^\uFEFF/, '')
		.split(/\r?\n/)
		.filter((row) => row.trim())
		.map((row) =>
			[...row.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)].map(([, cell = '']) =>
				cell.replace(/^"|"$/g, '').replaceAll('""', '"').trim()
			)
		);

export const splitRefs = (refs: string) =>
	refs
		.split(/[\s,;]+/)
		.filter(Boolean)
		.flatMap((ref) => {
			const [, prefix, first, last] = ref.match(/^([A-Z]+)(\d+)-\1(\d+)$/) ?? [];

			return prefix
				? Array.from(
						{ length: Number(last) - Number(first) + 1 },
						(_, index) => `${prefix}${Number(first) + index}`
					)
				: [ref];
		});

const XML_ENTITIES = new Map([
	['&lt;', '<'],
	['&gt;', '>'],
	['&quot;', '"'],
	['&apos;', "'"],
	['&amp;', '&']
]);

const columnIndex = (letters: string) =>
	[...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;

const cellText = (content: string) =>
	[...content.matchAll(/<(?:t|v)\b[^>]*>([^<]*)</g)]
		.map(([, text]) => text)
		.join('')
		.replace(/&\w+;/g, (entity) => XML_ENTITIES.get(entity) ?? entity)
		.trim();

// openpyxl writes inline strings. This parser doesn't resolve shared string indices.
export const parseSheet = (xml: string) =>
	[...xml.matchAll(/<row\b[^>]*>(.*?)<\/row>/gs)].map(([, row = '']) => {
		const cells: string[] = [];
		const entries = row.matchAll(/<c r="([A-Z]+)\d+"[^>]*?(?:\/>|>(.*?)<\/c>)/gs);

		for (const [, letters = '', content = ''] of entries)
			cells[columnIndex(letters)] = cellText(content);

		return Array.from(cells, (cell) => cell ?? '');
	});

const readTable = Effect.fn('readTable')(function* (path: string) {
	if (path.endsWith('.xlsx'))
		return parseSheet(yield* run(ChildProcess.make`unzip -p ${path} xl/worksheets/sheet1.xml`));

	const fs = yield* FileSystem.FileSystem;

	return parseCsv(yield* fs.readFileString(path));
});

export const refsMatching = (lines: ReadonlyArray<BomLine>, pattern: RegExp) =>
	lines.filter((line) => pattern.test(line.mpn)).flatMap((line) => splitRefs(line.refs));

export const normalizePartNumber = (number: string) =>
	number.toUpperCase().replace(/[^A-Z0-9]/g, '');

// Raspberry Pi parts go by an order code (SC1509-A4) or a stepping-marked name (RP2350A0A4) as well as the part name.
const RASPBERRY_PI_PARTS: [RegExp, string][] = [
	[/^(SC1509|RP2350A0A\d)/, 'RP2350A'],
	[/^(SC1510|RP2350B0A\d)/, 'RP2350B'],
	[/^SC1169/, 'RMC20452T']
];

const partName = (mpn: string) =>
	RASPBERRY_PI_PARTS.find(([pattern]) => pattern.test(mpn.toUpperCase()))?.[1] ?? mpn.toUpperCase();

// Distributors list some parts with a packaging suffix (TL3342F160QG/TR, S2B-PH-SM4-TB(LF)(SN)) or different spacing (PTS810SJM250SMTR LFS).
export function isSamePart(bomMpn: string, listedMpn: string) {
	const [bom, listed] = [partName(bomMpn), partName(listedMpn)];

	return (
		normalizePartNumber(listed) === normalizePartNumber(bom) ||
		new RegExp(`^${RegExp.escape(bom)}[/#(-]`).test(listed)
	);
}

export class BomColumnsError extends Schema.TaggedError<BomColumnsError>()('BomColumnsError', {
	message: Schema.String
}) {}

// PCBWay's BOM template marks required columns with a leading *.
const columnMatching = (header: string[], pattern: RegExp) =>
	header.findIndex((name) => pattern.test(name.replace(/^\*/, '')));

const QTY_COLUMN = /^(qty|quantity)/i;
const MPN_COLUMN = /mfg part|mpn|manufacturer part/i;

export const readBom = Effect.fn('readBom')(function* (path: string) {
	const table = yield* readTable(path);

	// Some BOMs put a title above the header.
	const headerRow = table.findIndex(
		(row) => columnMatching(row, QTY_COLUMN) >= 0 && columnMatching(row, MPN_COLUMN) >= 0
	);

	if (headerRow < 0)
		return yield* new BomColumnsError({ message: `No quantity and MPN columns in ${path}` });

	const header = table[headerRow] ?? [];
	const rows = table.slice(headerRow + 1);
	const column = (pattern: RegExp) => columnMatching(header, pattern);

	const columns = {
		refs: column(/designator|references?|^refs?$|^ref ?des/i),
		qty: column(QTY_COLUMN),
		mpn: column(MPN_COLUMN),
		fit: column(/^(fit|populate)$/i),
		notes: column(/\bnotes?$/i)
	};

	const lines: BomLine[] = rows.map((row) => ({
		refs: row[columns.refs] ?? '',
		qty: Number(row[columns.qty]),
		mpn: row[columns.mpn] ?? '',
		fitted:
			!/^(no|dnp|n)$/i.test(row[columns.fit] ?? '') &&
			!/\bDNP\b|do not (populate|fit)/i.test(row[columns.notes] ?? ''),
		row
	}));

	return { column, lines };
});
