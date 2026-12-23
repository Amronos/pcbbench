import { Effect, FileSystem, Schema } from 'effect';
import { HttpClient } from 'effect/http';
import { ChildProcess } from 'effect/process';
import { createHash } from 'node:crypto';
import { run } from '../command.ts';

// Published, known-good boards that calibrate the evaluator. They are not benchmark entries: no agent made them,
// nothing under runs/ refers to them, and their files are fetched by checksum instead of being copied into the repo.
export type Reference = {
	id: string;
	title: string;
	publisher: string;
	revision: string;
	license: string;
	page: string;
	files: ReadonlyArray<{ url: string; sha256: string }>;
	// Paths of the board and project once the files are in place, relative to the reference's cache folder.
	board: string;
	project: string;
	// The board parser reads KiCad 8 and later, so older boards are saved in the current format first.
	upgrade: boolean;
	roles: {
		rp2350: string;
		usb: string;
		crystal: string;
		bootButton: string;
		runButton: string;
		microSd?: string;
	};
	// Manufacturer part numbers from the published BOM where the footprint value isn't one.
	mpns: Readonly<Record<string, string>>;
	unfitted: RegExp;
};

const RASPBERRY_PI_ASSETS = 'https://pip-assets.raspberrypi.com/categories/1214-rp2350/documents';

const OLIMEX_COMMIT = '74b030363ca03eea5bfa6dac59cbcd9e4277e910';

const OLIMEX_FILES = `https://raw.githubusercontent.com/OLIMEX/RP2350-PICO2-BB48/${OLIMEX_COMMIT}/HARDWARE/RP2350-PICO2-BB48.REV.A`;

const raspberryPiMinimal = (variant: 'A' | 'B', document: string, sha256: string): Reference => {
	const name = `RPI-RP2350${variant}-MINIMAL_R4-S1`;

	return {
		id: `raspberry-pi-rp2350${variant.toLowerCase()}-minimal`,
		title: `RP2350${variant} Minimal KiCad design`,
		publisher: 'Raspberry Pi Ltd',
		revision: `${document}, board R4, schematic S1`,
		license: 'MIT',
		page: 'https://pip.raspberrypi.com/categories/1214-rp2350',
		files: [
			{
				url: `${RASPBERRY_PI_ASSETS}/${document}-RP2350${variant}%20Minimal%20KiCAD.zip`,
				sha256
			}
		],
		board: `${name}_public/${name}.kicad_pcb`,
		project: `${name}_public/${name}.kicad_pro`,
		upgrade: false,
		roles: { rp2350: 'U1', usb: 'J1', crystal: 'X1', bootButton: 'SW1', runButton: 'SW2' },
		mpns: { X1: 'ABM8-272-T3' },
		unfitted: /^NO-FIT$/
	};
};

export const REFERENCES: ReadonlyArray<Reference> = [
	raspberryPiMinimal(
		'A',
		'RP-010328-CA-1',
		'c0b858d78f56fa271a827064198e8ee81e4ec246234ce6659be8a1fcd877d06b'
	),
	raspberryPiMinimal(
		'B',
		'RP-010329-CA-1',
		'586c6e0d55452cdda6354ffde964e9c3b11a9f91eb903f5b5f67e47788af3baa'
	),
	{
		id: 'olimex-rp2350-pico2-bb48',
		title: 'RP2350-PICO2-BB48',
		publisher: 'Olimex Ltd',
		revision: `Rev A, commit ${OLIMEX_COMMIT}`,
		license: 'MIT',
		page: 'https://github.com/OLIMEX/RP2350-PICO2-BB48',
		files: [
			{
				url: `${OLIMEX_FILES}/PICO2-BB48_Rev_A.kicad_pcb`,
				sha256: 'fdabaed8dc2027d94100deb2d7dc30c2ff95d1fbefdad8f1790b95cc8c9e2b27'
			},
			{
				url: `${OLIMEX_FILES}/PICO2-BB48_Rev_A.kicad_pro`,
				sha256: 'eeea940f8d77c992e2227a87af1917efdaae8c97c3b1814cafc4a7fdae8dbf67'
			}
		],
		board: 'PICO2-BB48_Rev_A.kicad_pcb',
		project: 'PICO2-BB48_Rev_A.kicad_pro',
		upgrade: true,
		// The BB48R variant fits the microSD socket, PSRAM and second flash that the BOM marks NA(...).
		roles: {
			rp2350: 'U3',
			usb: 'USB-C1',
			crystal: 'Q1',
			bootButton: 'BOOT1',
			runButton: 'RST1',
			microSd: 'MICRO_SD1'
		},
		mpns: { Q1: 'ABM8-12.000MHZ-D2Y-T' },
		unfitted: /^NA\b/
	}
];

export class ReferenceError extends Schema.TaggedError<ReferenceError>()('ReferenceError', {
	message: Schema.String
}) {}

export const referencePaths = (reference: Reference) => {
	const directory = `${import.meta.dir}/../.state/references/${reference.id}`;

	return {
		directory,
		board: `${directory}/${reference.board}`,
		project: `${directory}/${reference.project}`,
		fetched: `${directory}/fetched`
	};
};

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

// The fetched marker is written last, so an interrupted fetch starts over.
export const fetchReference = Effect.fn('fetchReference')(function* (
	reference: Reference,
	kicadCli: string
) {
	const fs = yield* FileSystem.FileSystem;
	const paths = referencePaths(reference);
	const { directory } = paths;

	if (yield* fs.exists(paths.fetched)) return paths;
	yield* fs.remove(directory, { recursive: true, force: true });
	yield* fs.makeDirectory(directory, { recursive: true });
	const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);

	for (const { url, sha256: expected } of reference.files) {
		const bytes = new Uint8Array(yield* (yield* client.get(url)).arrayBuffer);
		const actual = sha256(bytes);

		if (actual !== expected)
			return yield* new ReferenceError({
				message: `${url} has SHA-256 ${actual}, expected ${expected}`
			});

		const file = `${directory}/${decodeURIComponent(url.slice(url.lastIndexOf('/') + 1))}`;
		yield* fs.writeFile(file, bytes);

		if (file.endsWith('.zip')) yield* run(ChildProcess.make`unzip -q -o ${file} -d ${directory}`);
	}

	if (reference.upgrade) yield* run(ChildProcess.make`${kicadCli} pcb upgrade ${paths.board}`);
	yield* fs.writeFileString(paths.fetched, '');

	return paths;
});
