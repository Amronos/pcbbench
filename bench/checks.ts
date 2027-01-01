import { DETOUR_ZERO_MM, RISE_FULL_C, RISE_ZERO_C } from './audit.ts';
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

export type Drc = {
	errors: number;
	byType: Record<string, number>;
	shorts: ReadonlyArray<ReadonlyArray<string>>;
};

export function noShorts({ shorts, byType }: Pick<Drc, 'shorts' | 'byType'>): Fatal {
	const contacts = (byType.shorting_items ?? 0) + (byType.tracks_crossing ?? 0);
	const nets = shorts.map((group) => group.join(' to ')).join('; ');

	return {
		label: 'No shorts',
		status: passedIf(!shorts.length && !contacts),
		detail:
			nets || (contacts ? `${contacts} copper contacts reported by KiCad` : 'No shorts reported')
	};
}

// byType mixes warnings with errors. Use process checks enforced in drc.ts,
// not the total, which includes shorts and unrelated project rules.
const PROCESS_RULES = [
	'invalid_outline',
	'track_width',
	'connection_width',
	'drill_out_of_range',
	'annular_width',
	'copper_edge_clearance',
	'hole_to_hole',
	'hole_clearance'
];

export function drcErrors({ errors, byType }: Drc): Unscored {
	const defects = PROCESS_RULES.filter((type) => errors && byType[type]);

	return {
		label: 'DRC errors',
		status: passedIf(!defects.length),
		severity: defects.includes('invalid_outline') ? 'fundamental' : 'major',
		share: Number(!defects.length),
		detail:
			defects.map((rule) => `${rule}: ${byType[rule]}`).join('; ') ||
			'No outline, width, drill or edge violations reported'
	};
}

export const requiredConnectorsMate = (
	review: ConnectorReview,
	required: ReadonlyArray<{ ref: string }>
): Fatal => {
	const refs = new Set(required.map((connector) => connector.ref));
	const blocked = review.blocked.filter((connector) => refs.has(connector.ref));

	return {
		label: 'Required connectors can be mated',
		status: passedIf(!blocked.length),
		detail:
			blocked.map(({ ref, reason }) => `${ref}: ${reason}`).join('; ') || 'All have a clear path in'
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
