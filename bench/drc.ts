import { Schema } from 'effect';

export const Violation = Schema.Struct({ severity: Schema.String, type: Schema.String });

type Rated = typeof Violation.Type;

const DrcViolation = Schema.Struct({
	...Violation.fields,
	description: Schema.String,
	items: Schema.Array(Schema.Struct({ description: Schema.String, uuid: Schema.String }))
});

type Located = Omit<typeof DrcViolation.Type, 'severity'>;

export const DrcReport = Schema.Struct({
	violations: Schema.Array(DrcViolation),
	unconnected_items: Schema.Array(Schema.Unknown)
});

const withRest = <S extends Schema.Struct.Fields>(fields: S) =>
	Schema.StructWithRest(Schema.Struct(fields), [Schema.Record(Schema.String, Schema.Unknown)]);

export const Project = Schema.fromJsonString(
	withRest({
		board: withRest({
			design_settings: withRest({
				rules: Schema.Record(Schema.String, Schema.Unknown),
				rule_severities: Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.String)))
			})
		})
	})
);

// The finest PCBWay builds at any difficulty, from its quote form and advanced capabilities: rule, its DRC
// check, and the minimum in mm. Finer-than-standard copper costs more, which the board's quote prices in.
const PCBWAY_MINIMUMS = [
	['min_track_width', 'track_width', 0.075],
	['min_clearance', 'clearance', 0.075],
	['min_through_hole_diameter', 'drill_out_of_range', 0.15],
	['min_via_annular_width', 'annular_width', 0.075],
	['min_copper_edge_clearance', 'copper_edge_clearance', 0.2],
	['min_hole_to_hole', 'hole_to_hole', 0.28]
] as const;

// Fatal checks read these, so the agent's settings can't lower them.
const FATAL_DRC_CHECKS = ['shorting_items', 'tracks_crossing', 'unconnected_items'];

// Raises the board minimums to PCBWay's and clears exclusions, so loosening or excluding rules
// doesn't hide copper the fab can't make. Board minimums apply over netclasses and custom rules.
export function floorRules(project: typeof Project.Type) {
	const settings = project.board.design_settings;

	return {
		...project,
		board: {
			...project.board,
			design_settings: {
				...settings,
				drc_exclusions: [],
				rules: {
					...settings.rules,
					...Object.fromEntries(
						PCBWAY_MINIMUMS.map(([rule, , minMm]) => [
							rule,
							Math.max(Number(settings.rules[rule] ?? 0), minMm)
						])
					)
				},
				rule_severities: {
					...settings.rule_severities,
					...Object.fromEntries(
						[...PCBWAY_MINIMUMS.map(([, check]) => check), ...FATAL_DRC_CHECKS].map((check) => [
							check,
							'error'
						])
					)
				}
			}
		}
	};
}

export const bySeverity = (violations: ReadonlyArray<Rated>) => ({
	errors: violations.filter((violation) => violation.severity === 'error').length,
	warnings: violations.filter((violation) => violation.severity === 'warning').length
});

// KiCad only warns about copper narrower than the board's own minimum connection width, but the fab has to make that copper.
const DRC_MANUFACTURING_ERRORS = ['connection_width'];

// The footprint differs from its library copy. That's an edit to the footprint, not a design fault.
const DRC_IGNORED = ['lib_footprint_mismatch'];

const classifyDrc = (violations: ReadonlyArray<Rated>) =>
	violations.flatMap((violation) =>
		DRC_IGNORED.includes(violation.type)
			? []
			: [
					DRC_MANUFACTURING_ERRORS.includes(violation.type)
						? { ...violation, severity: 'error' }
						: violation
				]
	);

const countByType = (violations: ReadonlyArray<Rated>) =>
	Object.fromEntries(
		[...Map.groupBy(violations, (violation) => violation.type)].map(([type, group]) => [
			type,
			group.length
		])
	);

export const summarizeDrc = ({ violations, unconnected_items }: typeof DrcReport.Type) => ({
	...bySeverity(classifyDrc(violations)),
	unconnectedItems: unconnected_items.length,
	byType: countByType(violations),
	shorts: shortedNets(violations)
});

// KiCad reports touching copper as a short, a track crossing, or a clearance violation of 0 mm,
// such as a track over a teardrop.
const touches = ({ type, description }: Located) =>
	type === 'shorting_items' ||
	type === 'tracks_crossing' ||
	(type === 'clearance' && /actual 0\.0+ mm\)/.test(description));

// Items name their net in brackets. Copper without a net joins every net it touches.
const copperNode = ({ description, uuid }: Located['items'][number]) => {
	const net = description.match(/\[([^\]]+)\]/)?.[1];

	return net && net !== '<no net>' ? `net:${net}` : `item:${uuid}`;
};

// Groups of nets joined by touching copper, each sorted.
export function shortedNets(violations: ReadonlyArray<Located>) {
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
