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

	if (!findings.length || unknown.length)
		return {
			label,
			points,
			status: 'unverified',
			share: 0,
			detail: `${rule}. ${unknown.length ? `Missing evidence: ${names(unknown)}` : 'No matching parts identified.'}`
		};

	const passed = findings.length - failed.length;

	return {
		label,
		points,
		status: failed.length ? 'failed' : 'passed',
		share: passed / findings.length,
		detail: `${passed}/${findings.length} ${rule}.${failed.length ? ` Outside screen: ${names(failed)}` : ''}`
	};
}

function usbPort(port: Footprint) {
	const id = `${port.libId} ${port.value} ${port.mpn}`;

	if (!/^J\d/.test(port.ref) || !/USB|Type[ _-]?[AC]\b|GSB4111312HR/i.test(id)) return [];
	const typeC = port.pads.some((p) => p.number === 'A5');

	if (!typeC && !/USB(?:3(?:\.\d)?)?[ _-]?A(?:\W|_|$)|Type A|GSB4111312HR/i.test(id)) return [];

	const ground = typeC ? /^[AB](1|12)$/ : /^(4|7)$/;
	const data = typeC ? /^[AB](2|3|6|7|10|11)$/ : /^[235689]$/;
	const pins = terminals(port);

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

export function emcChecks(board: Board): Check[] {
	const ports = board.parts.flatMap(usbPort);
	const contacts: Finding[] = [];
	const clamps: Finding[] = [];
	const devices = board.parts.filter((p) => /^(?:TPD\dE|USBLC6|P?ESD|TVS)/i.test(p.mpn || p.value));

	for (const { port, grounds, lines } of ports) {
		for (const pad of grounds)
			contacts.push({ name: `${port.ref}.${pad.number}`, ok: breakout(board, port, pad) });

		for (const device of devices) {
			const pins = terminals(device);

			const nets = new Set(
				lines.filter((p) => pins.some((pin) => pin.net === p.net)).map((p) => p.net)
			);

			if (!nets.size) continue;
			const returns = pins.filter((p) => isGround(p.net)).map((p) => breakout(board, device, p));

			function localSignal(pad: Pad) {
				const routes = copperRoutes(localBoard(board, pad, clampRadius));

				return routes.route(pad.net).trunk({ ...port, pads: [pad] }, device, 0, false);
			}

			const close = [...nets].every((net) => lines.some((p) => p.net === net && localSignal(p)));

			clamps.push({
				name: `${port.ref}/${device.ref}`,
				ok:
					!returns.length || returns.includes(undefined)
						? undefined
						: close && returns.every(Boolean)
			});
		}
	}

	return [
		screen(
			'USB connector grounding',
			3,
			`USB ground contacts reach extended fill locally (${groundRadius} mm radius)`,
			contacts
		),
		screen(
			'USB clamp layout',
			2,
			`USB data clamps have connected pads within ${clampRadius} mm and local ground access (${groundRadius} mm radius)`,
			clamps
		)
	];
}
