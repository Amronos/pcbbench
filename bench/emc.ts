import type { Board, Footprint, Pad, Point } from './board.ts';
import { distance } from './geometry.ts';
import { isGround, terminals } from './netlist.ts';
import type { Check } from './rubric.ts';
import { copperRoutes } from './tasks/pd-hub/copper.ts';

type Finding = { name: string; ok: boolean | undefined };

function screen(label: string, points: number, rule: string, findings: Finding[]): Check {
	const unknown = findings.filter((f) => f.ok === undefined);
	const failed = findings.filter((f) => f.ok === false);

	const names = (items: Finding[]) =>
		items
			.slice(0, 4)
			.map((f) => f.name)
			.join(', ');

	const missing = unknown.length ? `Missing evidence: ${names(unknown)}` : '';

	if (!findings.length || (unknown.length && !failed.length))
		return {
			label,
			points,
			status: 'unverified',
			share: 0,
			detail: `${rule}. ${missing || 'No matching parts identified.'}`
		};

	const passed = findings.length - failed.length - unknown.length;
	const detail = [`${passed}/${findings.length} ${rule}.`];

	if (failed.length) detail.push(`Outside screen: ${names(failed)}`);

	if (missing) detail.push(missing);

	return {
		label,
		points,
		status: failed.length ? 'failed' : 'passed',
		share: passed / findings.length,
		detail: detail.join(' ')
	};
}

function usbPort(port: Footprint) {
	const id = `${port.libId} ${port.value} ${port.mpn}`;

	if (!/^(J\d|USB)/i.test(port.ref)) return [];
	const pins = terminals(port);
	const microB = /10103594-0001LF|USB[_ -]?Micro[_ -]?B/i.test(id);
	const typeC = /USB|Type[ _-]?C\b/i.test(id) && pins.some((p) => p.number === 'A5');
	const typeA = /USB(?:3(?:\.\d)?)?[ _-]?A(?:\W|_|$)|Type A|GSB4111312HR/i.test(id);

	if (!typeC && !typeA && !microB) return [];

	const ground = typeC ? /^[AB](1|12)$/ : microB ? /^5$/ : /^(4|7)$/;
	const data = typeC ? /^[AB](2|3|6|7|10|11)$/ : microB ? /^[23]$/ : /^[235689]$/;

	return [
		{
			port,
			grounds: pins.filter((p) => ground.test(p.number)),
			lines: pins.filter(
				(p) => data.test(p.number) && p.net && !isGround(p.net) && !/^unconnected/i.test(p.net)
			)
		}
	];
}

const groundRadius = 3;
const clampRadius = 10;

// Keep the local copper only. A distant connection on the same net is not a local bond.
function localBoard(board: Board, pad: Pad, radius: number) {
	const { copper } = board;
	const near = (p: Point) => distance(pad, p) <= radius;
	const zones = copper.zones.filter((z) => z.net === pad.net);

	const local = {
		...copper,
		tracks: copper.tracks.filter(
			(t) => t.net === pad.net && near(t.start) && near(t.end) && (!t.mid || near(t.mid))
		),
		vias: copper.vias.filter((v) => v.net === pad.net && near(v)),
		zones: zones.map((z) => ({
			...z,
			fills: z.fills.filter((f) => f.outline.length >= 3 && f.outline.every(near))
		}))
	};

	const parts = board.parts
		.map((p) => ({ ...p, pads: p.pads.filter((pin) => pin.net === pad.net && near(pin)) }))
		.filter((p) => p.pads.length);

	return { ...board, parts, copper: local };
}

function breakout(board: Board, owner: Footprint, pad: Pad) {
	if (!isGround(pad.net) || !board.copperLayers.length) return undefined;
	const zones = board.copper.zones.filter((z) => z.net === pad.net);

	const fills = zones
		.flatMap((z) => z.fills)
		.filter((f) => board.copperLayers.includes(f.layer) && f.outline.length >= 3);

	const targets = fills.filter((f) => f.outline.some((p) => distance(pad, p) > 2 * groundRadius));

	if (!targets.length) return undefined;
	const local = localBoard(board, pad, groundRadius);

	// Expose each filled polygon as a graph terminal on its actual layer. Stop at first contact;
	// never travel out through a large pour and back to a nearby via.
	for (const { layer, outline } of targets) {
		const target = { ...owner, pads: [{ ...pad, layers: [layer], outline }] };
		const routes = copperRoutes({ ...local, parts: [...local.parts, target] });

		if (routes.route(pad.net).trunk({ ...owner, pads: [pad] }, target, 0, false)) return true;
	}

	return zones.some((z) => !z.fills.length) ? undefined : false;
}

// Package pinouts in emc.md. Routing through a DQA NC pad alone reaches no diode.
function pinout(device: Footprint) {
	const id = (device.mpn || device.value).trim();

	if (/^TPD4E(?:02B04|05U06)(?:DQAR?)?$/i.test(id))
		return { inputs: ['1', '2', '4', '5'], grounds: ['3', '8'] };

	if (/^TPD2E2U06DRLR?$/i.test(id)) return { inputs: ['3', '5'], grounds: ['4'] };

	if (/^USBLC6-2SC6$/i.test(id)) return { inputs: ['1', '3', '4', '6'], grounds: ['2'] };

	if (/^PESD5V0X1UALD(?:,315)?$/i.test(id)) return { inputs: ['1'], grounds: ['2'] };
}

function reachesInputs(board: Board, port: Footprint, contacts: Pad[], target: Footprint) {
	if (!target.pads.length) return false;

	return contacts.every((pad) => {
		const routes = copperRoutes(localBoard(board, pad, clampRadius));

		return routes.route(pad.net).trunk({ ...port, pads: [pad] }, target, 0, false);
	});
}

function clampScreen(board: Board) {
	const devices = board.parts
		.filter(
			(p) =>
				/^(D\d|ESD|TVS)/i.test(p.ref) ||
				/TPD\dE|USBLC|ESD|TVS/i.test(`${p.mpn} ${p.value} ${p.libId}`)
		)
		.map((device) => ({
			device,
			pins: pinout(device),
			byNet: Map.groupBy(terminals(device), (pad) => pad.net)
		}));

	const groundBonds = new Map<Pad, boolean | undefined>();

	function groundBond(device: Footprint, number: string) {
		const pad = device.pads.find((p) => p.number === number);

		if (!pad || !isGround(pad.net)) return false;

		if (!groundBonds.has(pad)) groundBonds.set(pad, breakout(board, device, pad));

		return groundBonds.get(pad);
	}

	return (port: Footprint, net: string, contacts: Pad[]): Finding => {
		const name = `${port.ref}.${contacts.map((p) => p.number).join('/')}`;
		let missing: string | undefined;
		let failure = 'no data clamp';

		for (const { device, pins, byNet } of devices) {
			const pads = byNet.get(net);

			if (!pads) continue;

			if (!pins) {
				missing = `unfamiliar ${device.ref} ${device.mpn || device.value}`;
				continue;
			}

			const inputs = pads.filter((p) => pins.inputs.includes(p.number));

			if (!reachesInputs(board, port, contacts, { ...device, pads: inputs })) {
				failure = `no local path to ${device.ref} input`;
				continue;
			}

			const bonds = pins.grounds.map((number) => groundBond(device, number));

			if (bonds.includes(false)) failure = `${device.ref} ground`;
			else if (bonds.includes(undefined)) missing = `${device.ref} ground fill`;
			else return { name, ok: true };
		}

		return { name: `${name} (${missing ?? failure})`, ok: missing ? undefined : false };
	};
}

export function emcChecks(board: Board, openGrounds?: string): Check[] {
	const ports = board.parts.flatMap(usbPort);
	const contacts: Finding[] = [];
	const clamps: Finding[] = [];
	const checkClamp = clampScreen(board);

	for (const { port, grounds, lines } of ports) {
		for (const pad of grounds)
			contacts.push({ name: `${port.ref}.${pad.number}`, ok: breakout(board, port, pad) });

		for (const [net, pads] of Map.groupBy(lines, (p) => p.net))
			clamps.push(checkClamp(port, net, pads));
	}

	return [
		openGrounds
			? {
					label: 'USB connector grounding',
					points: 3,
					status: 'failed',
					share: 0,
					detail: openGrounds
				}
			: screen(
					'USB connector grounding',
					3,
					`USB ground contacts reach extended fill locally (${groundRadius} mm radius)`,
					contacts
				),
		screen(
			'USB clamp layout',
			2,
			`USB data nets reach external ESD inputs within ${clampRadius} mm with local ground access (${groundRadius} mm radius)`,
			clamps
		)
	];
}
