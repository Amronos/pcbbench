import type { Board, Footprint, Pad, Point, Track } from './board.ts';
import { arcThrough, cross, distance, pointToSegment, round, sub } from './geometry.ts';
import { isGround, terminals } from './netlist.ts';
import { RETURN_DETOUR_FULL_MM, returnPaths } from './return-path.ts';
import type { Check } from './rubric.ts';
import { copperRoutes } from './tasks/pd-hub/copper.ts';

// Layout review thresholds, not emissions or immunity test limits.
type Finding = { ok: boolean; detail: string };

function screen(
	label: string,
	points: number,
	rule: string,
	findings: Finding[],
	missingEvidence: string
): Check {
	const total = findings.length;

	if (!total) return { label, points, status: 'unverified', share: 0, detail: missingEvidence };

	const failures = findings.filter((f) => !f.ok);
	const passed = total - failures.length;
	const examples = (failures.length ? failures : findings).slice(0, 3).map((f) => f.detail);

	return {
		label,
		points,
		status: failures.length ? 'failed' : 'passed',
		share: passed / total,
		detail: `${passed}/${total} ${rule}. ${examples.join('; ')}`
	};
}

const signal = (net: string) => net && !isGround(net) && !/^unconnected/i.test(net);

function dataLines(port: Footprint) {
	if (!/^J\d/.test(port.ref)) return [];
	const typeC = port.pads.some((p) => p.number === 'A5');

	const typeA =
		port.pads.some((p) => p.number === '4' && isGround(p.net)) &&
		/USB|Type A|GSB4111312HR/i.test(`${port.libId} ${port.value}`);

	if (!typeC && !typeA) return [];
	const pins = typeC ? /^[AB](2|3|6|7|10|11)$/ : /^[235689]$/;
	const data = port.pads.filter((p) => pins.test(p.number) && signal(p.net));

	return [...Map.groupBy(data, (p) => p.net)].map(([net, pads]) => ({ port, net, pads }));
}

const noData = 'No USB data nets identified.';

function returnCheck(board: Board, nets: Set<string>): Check {
	const rule = `nets have ≥75% ground coverage, ≤10% or 2 mm uncovered and ≤${RETURN_DETOUR_FULL_MM} mm detour`;

	const result = (detail: string, findings: Finding[] = []) =>
		screen('USB return paths', 3, rule, findings, detail);

	if (!nets.size) return result(noData);

	if (!board.copper.tracks.some((t) => nets.has(t.net)))
		return { ...result('The USB data pins have no traces.'), status: 'failed' };

	if (
		board.copperLayers.length < 2 ||
		!board.copper.zones.some((z) => isGround(z.net) && z.fills.length)
	)
		return result('No ground plane fill to check USB return paths.');

	const { usb } = returnPaths(board, { usb: [...nets] });

	const findings = usb
		.filter((r) => r.mm >= 1)
		.map(({ net, mm, referencedMm, detour }) => {
			const extra = detour?.mm ?? 0;

			// Allow 1 mm at each end for escapes. Compare at the solver's 0.1 mm resolution.
			const allowance = Math.min(0.25 * mm, Math.max(2, 0.1 * mm));

			return {
				ok: referencedMm >= round(mm - allowance, 1) && extra <= RETURN_DETOUR_FULL_MM,
				detail: `${net} ${referencedMm}/${mm} mm over ground, ${Number.isFinite(extra) ? `${extra} mm detour` : 'no nearby return'}`
			};
		});

	return result('Need at least 1 mm of USB trace.', findings);
}

// Half-open scanline spans handle KiCad's cutouts without treating zone outlines as copper.
function spans(outline: Point[], y: number) {
	const xs: number[] = [];
	let a = outline.at(-1)!;

	for (const b of outline) {
		if (a.y > y !== b.y > y) xs.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
		a = b;
	}

	xs.sort((a, b) => a - b);

	return (x: number) => xs.some((right, i) => i % 2 && x >= xs[i - 1]! && x <= right);
}

const trackPath = ({ start, mid, end }: Track) =>
	mid ? arcThrough(start, mid, end) : [start, end];

const gridSteps = 30;
const stepsPerMm = 10;
const searchMm = gridSteps / stepsPerMm;

// Only through vias are supported. Search the clamp side for one that lands in a ground fill.
function localGround({ copper }: Board, pad: Pad) {
	const layer = pad.layers.find((l) => l.endsWith('.Cu'));
	const fills = copper.zones.filter((z) => z.net === pad.net).flatMap((z) => z.fills);
	const planes = fills.filter((f) => f.layer !== layer);

	if (!layer || !planes.length) return undefined;

	const vias = copper.vias.filter(
		(v) =>
			v.net === pad.net &&
			distance(v, pad) <= searchMm + 0.5 &&
			planes.some((p) => spans(p.outline, v.y)(v.x))
	);

	if (!vias.length) return false;
	const polygons = [pad.outline, ...fills.filter((f) => f.layer === layer).map((f) => f.outline)];

	const tracks = copper.tracks
		.filter((t) => t.net === pad.net && t.layer === layer)
		.flatMap((t) => {
			const pts = trackPath(t);

			return pts.slice(1).flatMap((b, i) => {
				const a = pts[i]!;

				return pointToSegment(pad, a, b) <= searchMm + t.width / 2
					? [{ a, b, r: t.width / 2 }]
					: [];
			});
		});

	const rows = new Map<number, ReturnType<typeof spans>[]>();
	const seen = new Set<number>([0]);
	const queue = [{ x: 0, y: 0, steps: 0 }];

	for (const { x, y, steps } of queue) {
		const p = { x: pad.x + x / stepsPerMm, y: pad.y + y / stepsPerMm };

		if (vias.some((v) => distance(v, p) <= v.size / 2)) return true;

		if (steps >= gridSteps) continue;

		if (!rows.has(y))
			rows.set(
				y,
				polygons.map((poly) => spans(poly, p.y))
			);

		if (
			!rows.get(y)!.some((inside) => inside(p.x)) &&
			!tracks.some((t) => pointToSegment(p, t.a, t.b) <= t.r)
		)
			continue;

		for (let dx = -1; dx <= 1; dx++)
			for (let dy = -1; dy <= 1; dy++) {
				const key = (x + dx) * (2 * gridSteps + 1) + y + dy;

				if (!seen.has(key)) {
					seen.add(key);
					queue.push({ x: x + dx, y: y + dy, steps: steps + 1 });
				}
			}
	}

	return false;
}

// These hubs, muxes, bridges and MCUs are not external clamps. Other ICs need review.
const usbEndpoint = /^(?:VL822|USB7206C|HD3SS3212|HD3SS3220|JMS583|RP2350[AB])/i;

function clampChecks(
	board: Board,
	lines: ReturnType<typeof dataLines>,
	nets: Set<string>
): Check[] {
	const placementLabel = 'USB clamp placement';
	const groundLabel = 'USB clamp grounding';

	const both = (status: 'failed' | 'unverified', detail: string): Check[] =>
		[placementLabel, groundLabel].map((label) => ({ label, points: 2, status, share: 0, detail }));

	if (!lines.length) return both('unverified', noData);

	const devices = board.parts.filter((p) => /TPD\dE|USBLC|ESD|TVS/i.test(`${p.mpn} ${p.value}`));
	const used = new Set<Footprint>();
	const placement: Finding[] = [];
	const ground: Finding[] = [];
	const routes = copperRoutes(board);

	for (const { port, net, pads } of lines) {
		const candidates = devices.flatMap((device) =>
			device.pads
				.filter((p) => p.net === net)
				.map((pin) => ({ device, pin, mm: Math.min(...pads.map((p) => distance(p, pin))) }))
		);

		if (!candidates.length) continue;
		const route = routes.route(net);
		candidates.sort((a, b) => a.mm - b.mm);

		const nearest = candidates.find(({ device, pin }) =>
			route.trunk(port, { ...device, pads: [pin] }, 0, false)
		);

		const { device, mm } = nearest ?? candidates[0]!;
		used.add(device);
		placement.push({
			ok: !!nearest && mm <= 10,
			detail: `${port.ref} to ${device.ref} ${net}: ${nearest ? `${round(mm)} mm` : 'open'}`
		});
	}

	if (!used.size) {
		const ports = new Set(lines.map((line) => line.port));

		const unknown = board.parts.find(
			(p) =>
				!ports.has(p) &&
				!(/^[RC]\d/.test(p.ref) && terminals(p).length === 2) &&
				!usbEndpoint.test(p.mpn || p.value) &&
				p.pads.some((pad) => nets.has(pad.net))
		);

		if (unknown)
			return both(
				'unverified',
				`Check ${unknown.ref} ${unknown.mpn || unknown.value} for USB data protection.`
			);

		return both('failed', 'No external ESD clamp on any USB data net.');
	}

	for (const device of used) {
		const paths = terminals(device)
			.filter((p) => isGround(p.net))
			.map((p) => localGround(board, p));

		if (paths.length && paths.every((v) => v === undefined)) continue;
		ground.push({ ok: paths.includes(true), detail: device.ref });
	}

	return [
		screen(
			placementLabel,
			2,
			'lines connect to a clamp within 10 mm of the port pad',
			placement,
			noData
		),
		screen(
			groundLabel,
			2,
			`clamps reach a ground plane via within ${gridSteps} steps of ${1 / stepsPerMm} mm`,
			ground,
			'No ground plane fill to check the clamp via.'
		)
	];
}

// Project the copper onto the board. The convex envelope penalizes long branches and
// large pours without counting overlapping pads, tracks and fills multiple times.
function envelope(points: Point[]) {
	const sorted = points.sort((a, b) => a.x - b.x || a.y - b.y);

	function half(order: Point[]) {
		const hull: Point[] = [];

		for (const p of order) {
			while (hull.length >= 2) {
				const a = hull.at(-2)!;

				if (cross(sub(hull.at(-1)!, a), sub(p, a)) > 0) break;
				hull.pop();
			}

			hull.push(p);
		}

		return hull.slice(0, -1);
	}

	const hull = [...half(sorted), ...half(sorted.reverse())];

	return Math.abs(hull.reduce((sum, p, i) => sum + cross(p, hull[(i + 1) % hull.length]!), 0)) / 2;
}

function switchNodes(board: Board) {
	const { parts, copper } = board;

	const controllerNets = new Set(
		parts
			.filter((p) => /^U\d/.test(p.ref))
			.flatMap(terminals)
			.filter(
				({ pinFunction, net }) =>
					/(?:^|[^a-z])(SW|LX|L[12])(?:[^a-z]|$)/i.test(pinFunction) ||
					/(?:^|[^a-z])(SW|LXO?)(?:[^a-z]|$)|-L[12]\)$/i.test(net)
			)
			.map((p) => p.net)
	);

	const nodes = new Set<string>();

	for (const part of parts.filter((p) => /^L\d/.test(p.ref))) {
		for (const { net } of terminals(part)) {
			if (signal(net) && controllerNets.has(net)) nodes.add(net);
		}
	}

	const findings: Finding[] = [];

	for (const net of nodes) {
		const tracks = copper.tracks.filter((t) => t.net === net);
		const fills = copper.zones.filter((z) => z.net === net).flatMap((z) => z.fills);

		if (!tracks.length && !fills.length) {
			findings.push({ ok: false, detail: `${net} has no traces or filled zones` });
			continue;
		}

		const points = parts
			.flatMap(terminals)
			.filter((p) => p.net === net)
			.flatMap((p) => p.outline);

		for (const f of fills) points.push(...f.outline);

		for (const t of tracks) {
			const offsets = [-t.width / 2, t.width / 2];

			for (const { x, y } of trackPath(t)) {
				for (const dx of offsets) {
					for (const dy of offsets) points.push({ x: x + dx, y: y + dy });
				}
			}
		}

		const area = envelope(points);
		findings.push({ ok: area <= 25, detail: `${net} ${round(area, 1)} mm²` });
	}

	return findings;
}

export function emcChecks(board: Board): Check[] {
	const lines = board.parts.flatMap(dataLines);
	const nets = new Set(lines.map((line) => line.net));

	return [
		returnCheck(board, nets),
		...clampChecks(board, lines, nets),
		screen(
			'Switch-node copper area',
			3,
			'switch nodes fit within a 25 mm² copper envelope',
			switchNodes(board),
			'Could not identify a switch net between a controller and an inductor.'
		)
	];
}
