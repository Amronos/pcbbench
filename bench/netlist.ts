import type { Footprint } from './board.ts';

export const isGround = (net: string) => /GND/i.test(net);

export const onNet = (footprint: Footprint, net: string) =>
	footprint.pads.some((pad) => pad.net === net);

// Two-pad parts that pass a supply straight through: fuses, ferrites, inductors and diodes.
export const SERIES_PART = /^(F|FB|L|D)\d/;

// Copper pads; some footprints add unnumbered paste-only pads.
export const terminals = (footprint: Footprint) => footprint.pads.filter((pad) => pad.number);

export const isTwoTerminal = (footprint: Footprint, prefix: 'R' | 'C') =>
	new RegExp(`^${prefix}\\d`).test(footprint.ref) && terminals(footprint).length === 2;

export const isResistor = (footprint: Footprint) => isTwoTerminal(footprint, 'R');

export const otherNet = (footprint: Footprint, net: string) =>
	terminals(footprint).find((pad) => pad.net !== net)?.net ?? '';

// Signal nets plus the far side of any series resistor that leads on to another chip.
export function signalNets(footprints: Footprint[], nets: string[]) {
	const isPower = (net: string) =>
		isGround(net) ||
		footprints.some(
			(footprint) =>
				isTwoTerminal(footprint, 'C') &&
				onNet(footprint, net) &&
				footprint.pads.some((pad) => isGround(pad.net))
		);

	const onChip = (net: string) =>
		footprints.some((footprint) => /^U\d/.test(footprint.ref) && onNet(footprint, net));

	const own = nets.filter((net) => net && !isPower(net));

	const beyond = own.flatMap((net) =>
		footprints
			.flatMap((footprint) =>
				isResistor(footprint) && onNet(footprint, net) ? [otherNet(footprint, net)] : []
			)
			.filter((other) => onChip(other) && !isPower(other))
	);

	return [...new Set([...own, ...beyond])];
}
