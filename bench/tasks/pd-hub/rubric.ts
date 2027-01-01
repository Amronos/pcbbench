import type { Board, Footprint } from '../../board.ts';
import { pointToSegment, trackLength } from '../../geometry.ts';
import { samples } from '../../layout-checks.ts';
import { isGround, isResistor, onNet, readOhms } from '../../netlist.ts';
import type { Check } from '../../rubric.ts';
import { check, core } from './core.ts';
import { copperRoutes, type Routes } from './copper.ts';
import {
	coupled,
	distinct,
	hubPins,
	lanes,
	net,
	part,
	pins,
	socketFaults,
	typeC,
	usb2,
	vbus,
	type Lane
} from './ports.ts';
import { busFault, ccController, currentSwitch, limitSet, powerPath } from './power.ts';
import { reviewChecks } from './review.ts';
import { thermal } from './thermal.ts';

function balanced({ tracks, vias }: Routes, [a, b]: Lane['pairs'][number]) {
	const segments = (leg: string[]) => leg.flatMap((n) => tracks.get(n) ?? []);
	const holes = (leg: string[]) => leg.flatMap((n) => vias.get(n) ?? []).length;
	const length = (leg: string[]) => segments(leg).reduce((sum, t) => sum + trackLength(t), 0);

	function close(leg: string[], mate: string[]) {
		const other = segments(mate);

		const near = segments(leg).reduce((sum, t) => {
			const points = samples(t);

			const paired = points.filter((p) =>
				other.some((u) => u.layer === t.layer && pointToSegment(p, u.start, u.end) <= 0.6)
			);

			return sum + (trackLength(t) * paired.length) / points.length;
		}, 0);

		return near >= 0.7 * length(leg);
	}

	return (
		holes(a) === holes(b) && Math.abs(length(a) - length(b)) <= 0.5 && close(a, b) && close(b, a)
	);
}

function grounded(jack: Footprint) {
	return jack.pads.some(
		(p) => (typeC(jack) ? /^(A|B)(1|12)$/ : /^4$/).test(p.number) && isGround(p.net)
	);
}

export function taskChecks(board: Board, runId?: string): Check[] {
	const parts = board.parts.filter((p) => p.isPart);
	const hub = parts.find((p) => part(p, /^(USB7206C|VL822[- ]?Q[78])/i));
	const routes = copperRoutes(board);
	const { checks, feeds } = core(parts, hub, routes);
	const jacks = parts.filter((p) => /^J\d/.test(p.ref) || /USB.*receptacle/i.test(p.libId));
	const remaining = new Set(jacks);
	const sockets = socketFaults(parts);

	const slots = [
		'Laptop USB-C',
		'Downstream USB-C 1',
		'Downstream USB-C 2',
		'Downstream USB-A 1',
		'Downstream USB-A 2'
	];

	const ports = new Map<number, { jack: Footprint; wiring: ReturnType<typeof lanes> }>();

	if (hub) {
		for (const [index, port] of hubPins(hub).ports.entries()) {
			const signals = pins(hub, [port[0], port[0] + 1]);

			const candidates = [...remaining].flatMap((jack) =>
				index || typeC(jack) ? [{ jack, wiring: lanes(parts, hub, port, jack) }] : []
			);

			const match =
				candidates.find((c) => c.wiring.results.length >= 2) ??
				candidates.find((c) => distinct(signals) && usb2(c.jack).every((n, i) => n === signals[i]));

			if (!match) continue;
			const slot = index ? (typeC(match.jack) ? 1 : 3) : 0;

			if (ports.has(slot) && ports.has(slot + 1)) continue;
			ports.set(ports.has(slot) ? slot + 1 : slot, match);
			remaining.delete(match.jack);
		}
	}

	const host = ports.get(0)?.jack;
	const charger = [...remaining].find((j) => typeC(j) && !usb2(j).some(Boolean) && !net(j, 'A2'));
	const buses = jacks.map(vbus).filter(Boolean);
	const shared = (bus: string) => buses.filter((n) => n === bus).length > 1;
	const cc = (j?: Footprint) => j && ccController(parts, j, routes);

	for (const [i, label] of slots.entries()) {
		const entry = ports.get(i);
		const jack = entry?.jack;
		const wiring = entry?.wiring;
		const controller = cc(jack);
		const selector = wiring?.selector ?? '';

		const selected =
			controller &&
			(controller === wiring?.integrated ||
				(routes.connected(selector) && onNet(controller, selector)));

		const results = wiring?.results ?? [];

		const open = results
			.flatMap((l) => l.pairs.flat(2))
			.filter((n) => routes.route(n).signalStatus() === 'open');

		const routed = results.filter((l) =>
			l.pairs.flat(2).every((n) => routes.route(n).signalStatus() === 'routed')
		);

		const faces = i < 3 ? 2 : 1;

		const crossed = results.some((a) =>
			results.some((b) => a.face === b.face && a.bank !== b.bank)
		);

		const complete =
			routed.length === 2 * faces &&
			!crossed &&
			routed.every((l) => coupled(parts, l)) &&
			jack &&
			grounded(jack) &&
			(faces === 1 || selected);

		const missing = !jack && !!hub && sockets.some((f) => f.includes(i < 3 ? 'USB-C' : 'USB-A'));

		const fault = missing
			? sockets.join('; ')
			: crossed
				? 'TX and RX use different mux banks'
				: open.length
					? `Open: ${open.join(', ')}`
					: '';

		const detail = `${jack?.ref ?? 'Unmapped'}: ${routed.length}/${2 * faces} routed pairs. ${fault || (complete ? 'TX coupled; matching TX/RX banks.' : 'Port wiring, coupling or selection incomplete or unsupported.')}`;

		const noHost =
			!i &&
			open.length &&
			[0, 1].every((face) =>
				results.some((l) => l.face === face && l.pairs.flat(2).some((n) => open.includes(n)))
			);

		checks.push(
			check(
				`${label} Gen 2 wiring`,
				i ? 3 : 5,
				complete ? 'passed' : fault ? 'failed' : 'unverified',
				detail,
				noHost || (!i && crossed) ? 'fundamental' : 'major'
			)
		);

		const sections = new Map(
			routed.flatMap((l) => l.pairs.map((pair) => [JSON.stringify(pair), pair] as const))
		);

		const matched = [...sections.values()].filter((pair) => balanced(routes, pair)).length;
		const measured = routed.length === 2 * faces;
		checks.push({
			label: `${label} differential geometry`,
			points: 1,
			share: measured ? matched / sections.size : 0,
			status: !measured ? 'unverified' : matched === sections.size ? 'passed' : 'failed',
			detail: `${matched}/${sections.size} traced pair sections meet spacing, skew and via screens.`
		});

		if (!i) continue;
		const bus = jack && vbus(jack);
		const result = jack && currentSwitch(parts, jack, routes);
		const ic = result?.ic;
		const problem = bus && shared(bus) ? `${bus} shared by sockets` : result?.fault;

		const good =
			!problem &&
			ic &&
			limitSet(parts, ic, routes) &&
			grounded(jack!) &&
			result.input &&
			feeds.has(result.input);

		checks.push(
			check(
				`${label} independent current limit`,
				3,
				good ? 'passed' : problem ? 'failed' : 'unverified',
				problem ??
					(good
						? `${ic.ref} protects ${bus}, limit network checked.`
						: (result?.unknown ??
							'Could not verify switch supply, ground, enable or limit setting.')),
				'major'
			)
		);
	}

	for (const [role, jack] of [
		['Input', charger],
		['Laptop', host]
	] as const) {
		const controller = cc(jack);
		const lines = jack ? pins(jack, ['A5', 'B5']) : [];

		const broken =
			jack && (!distinct(lines) || lines.every((n) => routes.route(n).signalStatus() === 'open'));

		const valid =
			controller &&
			part(
				controller,
				role === 'Input'
					? /^(STM32G0B1|CYPD4236|TPS65987|TPS25751|HUSB238|CH224Q)/i
					: /^(STM32G0B1|CYPD4236|TPS65987|TPS25751)/i
			);

		checks.push(
			check(
				`${role} PD CC wiring`,
				2,
				valid ? 'passed' : broken ? 'failed' : 'unverified',
				valid
					? `${jack!.ref} CC1/2 to ${controller.ref}`
					: `${jack?.ref ?? role}: no verified pair to a suitable controller.`,
				'major'
			)
		);
	}

	const input = charger && vbus(charger),
		output = host && vbus(host);

	const tied =
		input &&
		output &&
		(input === output ||
			parts.some(
				(p) => isResistor(p) && readOhms(p.value) === 0 && onNet(p, input) && onNet(p, output)
			));

	const path = charger && host && !tied ? powerPath(parts, charger, host, routes) : undefined;

	const fault = tied
		? 'Charger and laptop VBUS tied without isolation.'
		: !charger || !host
			? jacks.filter(typeC).length < 4 && ports.size === 5
				? 'Missing dedicated charger socket.'
				: undefined
			: (busFault(parts, charger, routes) ??
				busFault(parts, host, routes) ??
				(!path && powerPath(parts, charger, host, routes, true)
					? 'Incomplete routing on the switched path.'
					: undefined));

	checks.push(
		check(
			'Switched charger-to-laptop path',
			5,
			fault ? 'failed' : path ? 'passed' : 'unverified',
			fault ??
				(path ? `Power terminals via ${path.refs.join(', ')}.` : 'No verified switched path.'),
			tied ? 'catastrophic' : 'major'
		)
	);
	checks.push(thermal(board, path), ...reviewChecks(board, runId));

	return checks;
}
