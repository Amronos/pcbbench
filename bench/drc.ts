type Item = { description: string; uuid: string };

type Violation = { type: string; description: string; items: ReadonlyArray<Item> };

// KiCad reports touching copper as a short, a track crossing, or a clearance violation of 0 mm,
// such as a track over a teardrop.
const touches = ({ type, description }: Violation) =>
	type === 'shorting_items' ||
	type === 'tracks_crossing' ||
	(type === 'clearance' && /actual 0\.0+ mm\)/.test(description));

// Items name their net in brackets. Copper without a net joins every net it touches.
const copperNode = ({ description, uuid }: Item) => {
	const net = description.match(/\[([^\]]+)\]/)?.[1];

	return net && net !== '<no net>' ? `net:${net}` : `item:${uuid}`;
};

// Groups of nets joined by touching copper, each sorted.
export function shortedNets(violations: ReadonlyArray<Violation>) {
	let groups: Set<string>[] = [];

	for (const violation of violations.filter(touches)) {
		const nodes = violation.items.map(copperNode);
		const joined = groups.filter((group) => nodes.some((node) => group.has(node)));

		groups = [
			...groups.filter((group) => !joined.includes(group)),
			new Set([...nodes, ...joined.flatMap((group) => [...group])])
		];
	}

	return groups.flatMap((group) => {
		const nets = [...group].flatMap((node) =>
			node.startsWith('net:') ? [node.slice('net:'.length)] : []
		);

		return nets.length > 1 ? [nets.sort()] : [];
	});
}
