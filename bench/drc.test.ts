import { expect, test } from 'bun:test';
import { shortedNets } from './drc.ts';

// Trimmed from KiCad 11 DRC output for tracks added across a real board.
const item = (description: string, uuid = description) => ({ description, uuid });

const gndOverPad = {
	type: 'shorting_items',
	description: 'Items shorting two nets (nets GND and WL_D)',
	items: [item('Track [GND] on F.Cu, length 1.0000 mm'), item('Pad 5 [WL_D] of U7 on F.Cu')]
};

const unnetted = (net: string) => ({
	type: 'clearance',
	description: "Clearance violation (netclass 'Default' clearance 0.1500 mm; actual 0.0000 mm)",
	items: [
		item('Track [<no net>] on F.Cu, length 1.0000 mm', 'a2'),
		item(`Teardrop [${net}] on F.Cu`)
	]
});

test('touching copper shorts the nets it joins, through unnetted copper too', () => {
	expect(shortedNets([unnetted('WL_D'), unnetted('WL_CS')])).toEqual([['WL_CS', 'WL_D']]);
	expect(shortedNets([gndOverPad, unnetted('WL_D'), unnetted('WL_CS')])).toEqual([
		['GND', 'WL_CS', 'WL_D']
	]);
});

test('unnetted copper on one net and a nonzero gap are not shorts', () => {
	const gap = {
		...unnetted('+3V3'),
		description: "Clearance violation (netclass 'Supply' clearance 0.1500 mm; actual 0.1150 mm)"
	};

	expect(shortedNets([unnetted('WL_D'), gap])).toEqual([]);
});
