import type { Board, Footprint } from '../../board.ts';
import { counted, yes } from '../../checks.ts';
import { pointToSegment, trackLength } from '../../geometry.ts';
import { samples } from '../../layout-checks.ts';
import { isGround, isResistor, onNet } from '../../netlist.ts';
import type { Check } from '../../rubric.ts';
import { copperRoutes, type Routes } from './copper.ts';
import {
	distinct,
	hubPins,
	lanes,
	net,
	part,
	pins,
	typeC,
	usb2,
	vbus,
	type Lane
} from './ports.ts';
import { bypassed, ccController, currentSwitch, limitSet, monitored, powerPath } from './power.ts';
import { reviewChecks } from './review.ts';

function support(parts: Footprint[], hub: Footprint, { connected }: Routes) {
	const { clock, reset, config } = hubPins(hub);
	const xi = net(hub, clock);
	const rst = net(hub, reset);
	const settings = pins(hub, config);

	return [
		connected(xi) && parts.some((p) => /^Y\d/.test(p.ref) && onNet(p, xi)) && 'clock',
		connected(rst) && parts.some((p) => isResistor(p) && onNet(p, rst)) && 'reset resistor',
		distinct(settings) &&
			settings.every(connected) &&
			(config.length === 3
				? settings.every((n) => parts.some((p) => isResistor(p) && onNet(p, n)))
				: parts.some((p) => part(p, /^W25/i) && settings.every((n) => onNet(p, n)))) &&
			'straps or flash'
	].filter(Boolean);
}

function layout({ tracks, vias }: Routes, routed: Lane[], opens: string[]): Check[] {
	const length = (path: string[]) =>
		path.flatMap((n) => tracks.get(n) ?? []).reduce((sum, t) => sum + trackLength(t), 0);

	const holes = (path: string[]) => path.flatMap((n) => vias.get(n) ?? []).length;

	// Same-layer proximity along both conductors, allowing for fan-out at the ends.
	function close(path: string[], mate: string[]) {
		const other = mate.flatMap((n) => tracks.get(n) ?? []);

		const near = path
			.flatMap((n) => tracks.get(n) ?? [])
			.reduce((sum, t) => {
				const points = samples(t);

				const paired = points.filter((p) =>
					other.some((u) => u.layer === t.layer && pointToSegment(p, u.start, u.end) <= 0.6)
				);

				return sum + (trackLength(t) * paired.length) / points.length;
			}, 0);

		return near >= 0.7 * length(path);
	}

	const adjacent = routed.filter(({ pairs }) =>
		pairs.every(([a, b]) => close(a, b) && close(b, a))
	);

	const matched = routed.filter(({ pairs }) =>
		pairs.every(([a, b]) => holes(a) === holes(b) && Math.abs(length(a) - length(b)) <= 0.5)
	);

	return [
		{
			label: 'Continuous SuperSpeed routes through muxes and capacitors',
			points: 14,
			severity: 'fundamental',
			status: opens.length ? 'failed' : routed.length === 16 ? 'passed' : 'unverified',
			...counted(
				routed.length,
				16,
				opens.length
					? `pairs; no copper on ${opens.join(', ')}`
					: 'connector pairs including hub-side nets'
			)
		},
		{
			label: 'SuperSpeed pair proximity',
			points: 4,
			...counted(
				adjacent.length,
				16,
				'pairs within 0.6 mm on the same layer for ≥70% of each conductor'
			)
		},
		{
			label: 'SuperSpeed P/N track length difference ≤ 0.5 mm and equal via counts',
			points: 4,
			...counted(matched.length, 16, 'pairs by planar length on each side of any mux')
		}
	];
}

export function taskChecks(board: Board, runId?: string): Check[] {
	const parts = board.parts.filter((p) => p.isPart);
	const hub = parts.find((p) => part(p, /^(USB7206|VL822[- ]?Q[78])/i));
	const routes = copperRoutes(board);
	const found = hub ? support(parts, hub, routes) : [];
	const jacks = parts.filter((p) => /^J\d/.test(p.ref));
	const data: Footprint[] = [];
	const legacy: Footprint[] = [];
	const pairs: Lane[] = [];
	const opens = new Set<string>();
	const reversible: string[] = [];
	let host: Footprint | undefined;

	if (hub) {
		for (const [index, port] of hubPins(hub).ports.entries()) {
			const [d] = port;
			const signals = pins(hub, [d, d + 1]);

			if (!distinct(signals)) continue;

			const jack = jacks.find(
				(p) => !data.includes(p) && usb2(p).every((n, i) => n === signals[i])
			);

			if (!jack || (!index && !typeC(jack))) continue;

			if (index && data.filter((p) => p !== host && typeC(p) === typeC(jack)).length >= 2) continue;

			if (!index) host = jack;

			data.push(jack);

			if (
				signals.every(routes.connected) &&
				(!typeC(jack) || pins(jack, ['B6', 'B7']).every((n, i) => n === signals[i]))
			)
				legacy.push(jack);
			const { results, selector, integrated } = lanes(parts, hub, port, jack);

			// A marginal pad contact can fool the geometric model. Only cap a known
			// conductor with no route at all, not an ambiguous intersection.
			for (const lane of results) {
				for (const n of lane.pairs.flat(2)) {
					if (routes.tracks.has(n) || board.copper.zones.some((z) => z.net === n)) continue;

					if (!routes.connected(n)) opens.add(n);
				}
			}

			const routed = results.filter(({ pairs }) =>
				pairs.flat(2).every((n) => routes.connected(n) && routes.route(n).allTracks)
			);

			pairs.push(...routed);
			const cc = ccController(parts, jack, routes);

			if (
				typeC(jack) &&
				routed.length === 4 &&
				cc &&
				(cc === integrated || (selector && routes.connected(selector) && onNet(cc, selector)))
			)
				reversible.push(jack.ref);
		}
	}

	const charger = jacks.find(
		(p) => typeC(p) && !data.includes(p) && !usb2(p).some(Boolean) && vbus(p)
	);

	const pd = [charger, host].flatMap((p) => {
		const ic = p && ccController(parts, p, routes);

		return p && ic && part(ic, /^(STM32G0B1|CYPD4236|TPS65987|TPS25751|HUSB238|CH224Q)/i)
			? [{ jack: p, ic }]
			: [];
	});

	const path = charger && host && powerPath(parts, charger, host, routes);
	const tied = charger && host && vbus(charger) === vbus(host);
	const faults: string[] = [];

	const protectedPorts = data.flatMap((p) => {
		if (p === host || !vbus(p)) return [];

		if (jacks.some((j) => j !== p && vbus(j) === vbus(p))) {
			faults.push(`${p.ref} shares ${vbus(p)}`);

			return [];
		}

		const ic = currentSwitch(parts, p, routes);

		if (!ic) return [];
		const jumper = bypassed(parts, ic);

		if (!jumper) return [ic];

		faults.push(`${jumper.ref} bypasses ${ic.ref}`);

		return [];
	});

	const configured = protectedPorts.filter((ic) => limitSet(parts, ic, routes));

	const coupled = pairs.filter(
		({ tx, pairs }) => tx && pairs.some((pair) => pair.every((leg) => leg.length === 2))
	);

	const arrays = parts.filter(
		(p) => part(p, /^(TPD[24]E|USBLC6|ESD)/i) && p.pads.some((pad) => isGround(pad.net))
	);

	const exposed = new Set(
		data.flatMap((p) =>
			pins(
				p,
				typeC(p)
					? ['A2', 'A3', 'B2', 'B3', 'A10', 'A11', 'B10', 'B11', 'A6', 'A7']
					: [2, 3, 5, 6, 8, 9]
			)
		)
	);

	const clamped = [...exposed].filter(
		(n) => routes.connected(n) && arrays.some((p) => onNet(p, n))
	);

	return [
		{
			label: 'Recognized Gen 2 hub and support circuits',
			points: 3,
			share: found.length / 3,
			detail: found.join(', ') || 'No recognized routed support circuits'
		},
		{
			label: 'Distinct USB 2.0 hub ports',
			points: 5,
			...counted(legacy.length, 5, 'routed D+/D− pairs including both C orientations')
		},
		{
			label: 'Type-C CC and orientation control',
			points: 4,
			...counted(reversible.length, 3, 'data ports with four pairs and CC selection')
		},
		{
			label: 'PD controller CC connections',
			points: 4,
			...counted(pd.length, 2, 'charger and laptop CC pairs')
		},
		{
			label: 'Switched charger-to-laptop VBUS topology',
			points: 6,
			severity: 'catastrophic',
			status: tied ? 'failed' : path ? 'passed' : 'unverified',
			...yes(
				!!path,
				path
					? `${path.refs.join(' → ')}; 100 W and reverse blocking unverified`
					: tied
						? 'Charger and laptop VBUS tied directly, no isolation'
						: 'No known switched path between distinct rails'
			)
		},
		{
			label: 'PD trunk width',
			points: 3,
			...yes(
				!!path?.wide,
				'Requires a continuous path through fills or ≥0.6 mm traces on each rail'
			)
		},
		{
			label: 'PD via redundancy',
			points: 2,
			...yes(!!path?.redundant, 'Switched path must survive loss of any single via')
		},
		{
			label: 'PD voltage monitoring',
			points: 2,
			...counted(
				pd.filter(({ ic, jack }) => monitored(parts, vbus(jack), ic, routes)).length,
				2,
				'ports with routed dividers or integrated sensing'
			)
		},
		{
			label: 'Separate downstream current-limit outputs',
			points: 5,
			severity: 'major',
			status: faults.length ? 'failed' : protectedPorts.length === 4 ? 'passed' : 'unverified',
			...counted(protectedPorts.length, 4, ['independent switched outputs', ...faults].join('; '))
		},
		{
			label: 'Downstream current-limit settings',
			points: 2,
			...counted(configured.length, 4, 'fixed limits or routed ILIM/reference resistors')
		},
		{
			label: 'Series capacitors on TX pairs',
			points: 1,
			...counted(coupled.length, 8, 'connector TX pairs with both conductors coupled')
		},
		{
			label: 'Grounded ESD arrays on exposed data lines',
			points: 1,
			...counted(clamped.length, 42, 'connector data nets')
		},
		...layout(routes, pairs, [...opens]),
		...reviewChecks(parts, runId)
	];
}
