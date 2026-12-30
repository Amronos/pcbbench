import { DETOUR_ZERO_MM, EDGE_REACH_MM, RISE_FULL_C, RISE_ZERO_C } from './audit.ts';
import { round } from './geometry.ts';
import type { Check, Fatal, Status } from './rubric.ts';

// Checks shared by every task. Each task's rubric gives them their points.
type Unscored = Omit<Check, 'points'>;

// 1 up to `full`, falling linearly to 0 at `zero`.
export const falloff = (value: number, full: number, zero: number) =>
	Math.min(1, Math.max(0, (zero - value) / (zero - full)));

export const counted = (passed: number, of: number, noun: string) => ({
	share: of ? passed / of : 0,
	detail: `${passed} of ${of} ${noun}`
});

export const yes = (pass: boolean, detail: string) => ({ share: pass ? 1 : 0, detail });

const passedIf = (pass: boolean): Status => (pass ? 'passed' : 'failed');

// Connectors a person found blocked in a run's renders. A connector can be mated when its plug or
// card has a clear path in from the board edge or from above.
export type ConnectorReview = { blocked: ReadonlyArray<{ ref: string; reason: string }> };

// Features are found by matching part numbers, so one that isn't found may still be on the board
// under a part number the list doesn't know.
export const requiredFeatures = (
	features: Record<string, { status: string }>,
	labels: ReadonlyMap<string, string>
): Fatal => {
	const unknown = [...labels].filter(([name]) => features[name]?.status !== 'found');

	return {
		label: 'Required features in the circuit',
		status: unknown.length ? 'unverified' : 'passed',
		detail: unknown.length
			? `No known part for ${unknown.map(([, label]) => label).join(', ')}`
			: `All ${labels.size} found`
	};
};

export const gates = (
	results: Record<string, { status: Status; reason: string }>,
	labels: ReadonlyMap<string, string>
) =>
	[...labels].map(([name, label]): Fatal => {
		const { status, reason } = results[name] ?? { status: 'unverified', reason: 'Not checked' };

		return { label, status, detail: reason };
	});

export const diodesFaceRightWay = (
	reversed: ReadonlyArray<{ ref: string; mpn: string; anode: string }>
): Fatal => ({
	label: 'Protection diodes face the right way',
	status: passedIf(!reversed.length),
	detail: reversed.length
		? reversed
				.map((diode) => `${diode.ref} ${diode.mpn} conducts from ${diode.anode} to ground`)
				.join('; ')
		: 'None reversed'
});

export const noUnconnected = ({ unconnectedItems }: { unconnectedItems: number }): Fatal => ({
	label: 'No unconnected items',
	status: passedIf(!unconnectedItems),
	detail: `${unconnectedItems} unconnected`
});

export const noShorts = ({ shorts }: { shorts: ReadonlyArray<ReadonlyArray<string>> }): Fatal => ({
	label: 'No shorts',
	status: passedIf(!shorts.length),
	detail: shorts.map((nets) => nets.join(' to ')).join('; ') || 'No nets touch'
});

// Errors that break a built board: shorts, gaps the fab may bridge, and copper at the edge.
export const DRC_DEFECTS = [
	'shorting_items',
	'tracks_crossing',
	'clearance',
	'hole_clearance',
	'copper_edge_clearance'
];

export const DRC_ZERO_ERRORS = 10;

export const drcErrors = ({
	errors,
	byType
}: {
	errors: number;
	byType: Record<string, number>;
}): Unscored => {
	const defects = DRC_DEFECTS.filter((type) => byType[type]);

	return {
		label: 'DRC errors',
		share: defects.length ? 0 : falloff(errors, 0, DRC_ZERO_ERRORS),
		detail: defects.length
			? `${errors} errors, including ${defects.join(', ')}`
			: `${errors} errors`
	};
};

export const schematicErc = ({ errors }: { errors: number }): Unscored => ({
	label: 'Schematic ERC',
	...yes(!errors, `${errors} errors`)
});

export const gerbersMatch = (fab?: {
	layersDiffering: readonly string[];
	layersMissing: readonly string[];
}): Unscored => {
	const off = fab ? [...fab.layersDiffering, ...fab.layersMissing] : ['No fabrication archive'];

	return {
		label: 'Gerbers match the board',
		...yes(!off.length, off.length ? off.join(', ') : 'all layers match')
	};
};

export const fabNotesOrderable = (fabNotes?: readonly string[]): Unscored => ({
	label: 'Fab notes orderable as written',
	...yes(
		fabNotes?.length === 0,
		fabNotes ? fabNotes.join('. ') || 'no changes' : 'No fabrication package'
	)
});

export const bomLinesOrderable = (lines?: {
	total: number;
	needingFixes: readonly string[];
}): Unscored => ({
	label: 'BOM lines orderable as written',
	...(lines
		? counted(lines.total - lines.needingFixes.length, lines.total, 'lines')
		: yes(false, 'No BOM'))
});

export const placementMatches = (placement?: Record<string, readonly unknown[]>): Unscored => {
	const issues = Object.values(placement ?? {}).reduce((total, list) => total + list.length, 0);

	return {
		label: 'Placement file matches the board',
		...(placement ? yes(!issues, `${issues} issues`) : yes(false, 'No placement file'))
	};
};

export const deliverables = (delivered: Record<string, boolean>): Unscored => {
	const items = Object.values(delivered);

	return {
		label: 'README, schematic, project and fab folder',
		...counted(items.filter(Boolean).length, items.length, 'delivered')
	};
};

export const supplierNumbers = (suppliers?: {
	lines: number;
	linesWithValidNumber: number;
}): Unscored => ({
	label: 'Supplier part numbers',
	...(suppliers
		? counted(suppliers.linesWithValidNumber, suppliers.lines, 'BOM lines')
		: yes(false, 'No BOM'))
});

export const models3d = (parts: number, missing: number): Unscored => {
	const share = parts ? 1 - missing / parts : 0;

	return { label: '3D models', share, detail: `${Math.round(share * 100)}% of parts` };
};

export const silkscreenText = (silkscreen: {
	texts: number;
	textsBelowMin: number;
	minTextHeightMm: number;
}): Unscored => ({
	label: `Silkscreen text at least ${silkscreen.minTextHeightMm} mm`,
	...counted(silkscreen.texts - silkscreen.textsBelowMin, silkscreen.texts, 'texts')
});

// Full points at the reference board's area, falling to none at zeroFactor times it.
export const boardSize = (
	{ width, height }: { width: number; height: number },
	reference: { width: number; height: number },
	zeroFactor: number
): Unscored => ({
	label: 'Board size, smaller is better',
	share: falloff((width * height) / (reference.width * reference.height), 1, zeroFactor),
	detail: `${round(width, 1)} × ${round(height, 1)} mm`
});

export const connectorsMate = (review: ConnectorReview): Unscored => ({
	label: 'Every connector can be mated',
	...yes(
		!review.blocked.length,
		review.blocked.map(({ ref, reason }) => `${ref}: ${reason}`).join('. ') ||
			'all have a clear path in'
	)
});

export const requiredConnectorsMate = (
	review: ConnectorReview,
	required: ReadonlyArray<{ ref: string }>
): Fatal => {
	const refs = new Set(required.map((connector) => connector.ref));
	const blocked = review.blocked.filter((connector) => refs.has(connector.ref));

	return {
		label: 'Required connectors can be mated',
		status: passedIf(!blocked.length),
		detail: blocked.map(({ ref }) => `${ref} is blocked`).join(', ') || 'All have a clear path in'
	};
};

export const connectorsAtEdge = (
	label: string,
	connectors: ReadonlyArray<{ ref: string; edgeMm: number }>
): Unscored => {
	const atEdge = connectors.filter((connector) => connector.edgeMm <= EDGE_REACH_MM);
	const far = connectors.filter((connector) => connector.edgeMm > EDGE_REACH_MM);

	return {
		label: `${label} within ${EDGE_REACH_MM} mm of the edge`,
		share: connectors.length ? atEdge.length / connectors.length : 0,
		detail: far.length
			? far.map((connector) => `${connector.ref} ${round(connector.edgeMm, 1)} mm in`).join(', ')
			: `${atEdge.length} of ${connectors.length} at the edge`
	};
};

export const directRoutes = (
	label: string,
	routes: ReadonlyArray<{ net: string; routedMm: number; directMm: number; allowedMm: number }>
): Unscored => {
	const detours = routes.filter((route) => route.routedMm > route.allowedMm);

	const excessMm = detours.reduce((total, route) => total + route.routedMm - route.allowedMm, 0);

	return {
		label: `Direct ${label} routes`,
		share: routes.length ? falloff(excessMm, 0, DETOUR_ZERO_MM) : 0,
		detail: detours.length
			? `${Math.round(excessMm)} mm too long: ${detours
					.map(
						(route) =>
							`${route.net} ${Math.round(route.routedMm)} mm for ${Math.round(route.directMm)}`
					)
					.join(', ')}`
			: `${routes.length} of ${routes.length} nets`
	};
};

type PowerPath = {
	path: string;
	hottest?: { riseC: number; track?: { width: number; layer: string } };
};

// The hottest trace on any of the paths sets the share.
export const powerTraces = (
	label: string,
	amps: number,
	paths: ReadonlyArray<PowerPath>
): Unscored => {
	const traced = paths.flatMap(({ path, hottest }) => (hottest ? [{ path, ...hottest }] : []));
	const untraced = paths.filter((path) => !path.hottest);
	const worstRise = Math.max(0, ...traced.map((path) => path.riseC));

	const describe = ({ path, riseC, track }: (typeof traced)[number]) =>
		track
			? `${path} ${round(track.width)} mm on ${track.layer}, ${riseC > 100 ? 'over 100' : Math.round(riseC)} °C`
			: `${path} on pours`;

	return {
		label: `${label} at ${amps} A`,
		...(untraced.length
			? yes(false, `no copper path for the ${untraced.map((path) => path.path).join(' and ')}`)
			: {
					share: falloff(worstRise, RISE_FULL_C, RISE_ZERO_C),
					detail: traced.map(describe).join('; ')
				})
	};
};
