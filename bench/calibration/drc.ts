import { Effect, FileSystem, Schema } from 'effect';
import { ChildProcess } from 'effect/process';
import { basename } from 'node:path';
import { run } from '../command.ts';

// Copies of inspect.ts's schemas, PCBWay floor and DRC classification, which can't be imported because inspect.ts
// runs its command on import. Keep them in step until both move to a shared module.
const PCBWAY_MINIMUMS = [
	['min_track_width', 'track_width', 0.1],
	['min_clearance', 'clearance', 0.1],
	['min_through_hole_diameter', 'drill_out_of_range', 0.15],
	['min_via_annular_width', 'annular_width', 0.15],
	['min_copper_edge_clearance', 'copper_edge_clearance', 0.25],
	['min_hole_to_hole', 'hole_to_hole', 0.28]
] as const;

const DRC_MANUFACTURING_ERRORS = ['connection_width'];
const DRC_IGNORED = ['lib_footprint_mismatch'];

const Violation = Schema.Struct({ severity: Schema.String, type: Schema.String });

const Drc = Schema.fromJsonString(
	Schema.Struct({
		violations: Schema.Array(Violation),
		unconnected_items: Schema.Array(Schema.Unknown)
	})
);

const withRest = <S extends Schema.Struct.Fields>(fields: S) =>
	Schema.StructWithRest(Schema.Struct(fields), [Schema.Record(Schema.String, Schema.Unknown)]);

const Project = Schema.fromJsonString(
	withRest({
		board: withRest({
			design_settings: withRest({
				rules: Schema.Record(Schema.String, Schema.Unknown),
				rule_severities: Schema.Record(Schema.String, Schema.String)
			})
		})
	})
);

// DRC as inspect.ts runs it: board minimums raised to PCBWay's, zones refilled, errors counted after classification.
export const flooredDrc = Effect.fn('flooredDrc')(function* (
	paths: { board: string; project: string },
	kicadCli: string,
	edit: (pcb: string) => string = (pcb) => pcb
) {
	const fs = yield* FileSystem.FileSystem;
	const work = yield* fs.makeTempDirectoryScoped({ prefix: 'pcbbench-calibration-' });
	const board = `${work}/${basename(paths.board)}`;
	const project = board.replace(/\.kicad_pcb$/, '.kicad_pro');

	yield* fs.writeFileString(board, edit(yield* fs.readFileString(paths.board)));
	const settings = yield* Schema.decodeEffect(Project)(yield* fs.readFileString(paths.project));
	const { rules, rule_severities } = settings.board.design_settings;

	const floored = {
		...settings,
		board: {
			...settings.board,
			design_settings: {
				...settings.board.design_settings,
				rules: {
					...rules,
					...Object.fromEntries(
						PCBWAY_MINIMUMS.map(([rule, , minMm]) => [
							rule,
							Math.max(Number(rules[rule] ?? 0), minMm)
						])
					)
				},
				rule_severities: {
					...rule_severities,
					...Object.fromEntries(PCBWAY_MINIMUMS.map(([, check]) => [check, 'error']))
				}
			}
		}
	};

	yield* fs.writeFileString(project, JSON.stringify(floored, null, 2));
	yield* run(
		ChildProcess.make`${kicadCli} pcb drc --format json --severity-error --severity-warning --refill-zones -o ${work}/drc.json ${board}`
	);
	const drc = yield* Schema.decodeEffect(Drc)(yield* fs.readFileString(`${work}/drc.json`));

	const violations = drc.violations.flatMap((violation) =>
		DRC_IGNORED.includes(violation.type)
			? []
			: [
					DRC_MANUFACTURING_ERRORS.includes(violation.type)
						? { ...violation, severity: 'error' }
						: violation
				]
	);

	return {
		errors: violations.filter((violation) => violation.severity === 'error').length,
		unconnectedItems: drc.unconnected_items.length,
		// inspect.ts counts every violation by type, warnings included.
		byType: Object.fromEntries(
			[...Map.groupBy(drc.violations, (violation) => violation.type)].map(([type, group]) => [
				type,
				group.length
			])
		)
	};
}, Effect.scoped);

export type DrcSummary = Effect.Success<ReturnType<typeof flooredDrc>>;
