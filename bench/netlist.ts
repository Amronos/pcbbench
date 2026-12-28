import type { Footprint } from './board.ts';

export const isGround = (net: string) => /GND/i.test(net);

export const onNet = (footprint: Footprint, net: string) =>
	footprint.pads.some((pad) => pad.net === net);

// Copper pads; some footprints add unnumbered paste-only pads.
export const terminals = (footprint: Footprint) => footprint.pads.filter((pad) => pad.number);

export const isTwoTerminal = (footprint: Footprint, prefix: 'R' | 'C' | 'D') =>
	new RegExp(`^${prefix}\\d`).test(footprint.ref) && terminals(footprint).length === 2;

export const isResistor = (footprint: Footprint) => isTwoTerminal(footprint, 'R');

export const otherNet = (footprint: Footprint, net: string) =>
	terminals(footprint).find((pad) => pad.net !== net)?.net ?? '';

export function readOhms(value: string) {
	const [, whole, unit = '', fraction] = value.match(/^([\d.]+)\s*([RkKM]?)(\d*)/) ?? [];

	return whole
		? Number(fraction ? `${whole}.${fraction}` : whole) * ({ k: 1e3, K: 1e3, M: 1e6 }[unit] ?? 1)
		: undefined;
}

// The USBLC6 internally connects pads like I/O1_1 and I/O1_6 even when KiCad assigns separate nets.
export function acrossEsd(footprints: readonly Footprint[], net: string) {
	const channel = (pinFunction: string) => pinFunction.match(/^I\/O\d+/)?.[0];
	const nets: string[] = [];

	for (const { pads } of footprints) {
		const channels = pads.filter((pad) => pad.net === net).map((pad) => channel(pad.pinFunction));

		if (!channels.length) continue;

		for (const pad of pads) {
			const id = channel(pad.pinFunction);

			if (pad.net !== net && id && channels.includes(id)) nets.push(pad.net);
		}
	}

	return nets;
}

// Ground, or a net decoupled to ground.
export const isPower = (footprints: readonly Footprint[], net: string) =>
	isGround(net) ||
	footprints.some(
		(footprint) =>
			isTwoTerminal(footprint, 'C') &&
			onNet(footprint, net) &&
			footprint.pads.some((pad) => isGround(pad.net))
	);

// Pads that a supply passes straight through: both ends of a fuse, ferrite, inductor or diode, or a
// transistor's non-gate pads.
export function passThroughPads(footprint: Footprint) {
	const pads = terminals(footprint);

	if (/^(F|FB|L|D)\d/.test(footprint.ref) && pads.length === 2) return pads;

	return /^Q\d/.test(footprint.ref) ? pads.filter((pad) => !/^G/i.test(pad.pinFunction)) : [];
}

// Non-ground nets a supply reaches from the start nets through pass-through pads.
export function supplyNets(footprints: readonly Footprint[], start: Iterable<string>) {
	const nets = new Set(start);
	const series = footprints.map(passThroughPads);

	for (const net of nets)
		for (const group of series)
			if (group.some((pad) => pad.net === net))
				for (const pad of group) if (!isGround(pad.net)) nets.add(pad.net);

	return nets;
}

// Signal nets plus the far side of any series resistor that leads on to another chip.
export function signalNets(footprints: Footprint[], nets: string[]) {
	const onChip = (net: string) =>
		footprints.some((footprint) => /^U\d/.test(footprint.ref) && onNet(footprint, net));

	const own = nets.filter((net) => net && !isPower(footprints, net));

	const beyond = own.flatMap((net) =>
		footprints
			.flatMap((footprint) =>
				isResistor(footprint) && onNet(footprint, net) ? [otherNet(footprint, net)] : []
			)
			.filter((other) => onChip(other) && !isPower(footprints, other))
	);

	return [...new Set([...own, ...beyond])];
}
