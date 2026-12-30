import type { Board } from './board.ts';
import {
	bomLinesOrderable,
	counted,
	deliverables,
	drcErrors,
	fabNotesOrderable,
	gerbersMatch,
	models3d,
	noShorts,
	noUnconnected,
	placementMatches,
	schematicErc,
	silkscreenText,
	yes
} from './checks.ts';
import { checkSilkscreen } from './layout-checks.ts';
import type { Check, Fatal } from './rubric.ts';

export type CommonEvidence = {
	erc: { errors: number };
	drc: {
		errors: number;
		schematicParityIssues?: number;
		unconnectedItems: number;
		byType: Record<string, number>;
		shorts: ReadonlyArray<ReadonlyArray<string>>;
	};
	needsFixes: {
		fabNotes: readonly string[];
		bomLines: {
			total: number;
			needingFixes: readonly string[];
			required: number;
			missing: readonly string[];
		};
	};
	fab: { layersDiffering: readonly string[]; layersMissing: readonly string[] };
	placement: Record<string, readonly unknown[]>;
	deliverables: Record<string, boolean>;
	parts: { lines: number; active: number };
	missing3dModels: { count: number };
};

const integrity = ({ label, status, detail }: Fatal, points: number): Check => ({
	label,
	points,
	...yes(status === 'passed', detail)
});

type Inspection = Pick<CommonEvidence, 'drc' | 'erc' | 'missing3dModels' | 'deliverables'>;

export function commonChecks(evidence: Inspection | CommonEvidence, board: Board): Check[] {
	const { drc } = evidence;
	const order = 'needsFixes' in evidence ? evidence : null;
	const bom = order?.needsFixes.bomLines;
	const dangling = (drc.byType.track_dangling ?? 0) + (drc.byType.via_dangling ?? 0);

	const silk = ['silk_overlap', 'silk_edge_clearance', 'silk_over_copper', 'line_width'].reduce(
		(sum, key) => sum + (drc.byType[key] ?? 0),
		0
	);

	return [
		integrity(noShorts(drc), 8),
		integrity(noUnconnected(drc), 6),
		{ ...drcErrors(drc), points: 5 },
		{ ...schematicErc(evidence.erc), points: 2 },
		{
			label: 'Schematic and board agree',
			points: 1,
			...yes(
				drc.schematicParityIssues === 0,
				`${drc.schematicParityIssues ?? 'Unknown'} parity issues`
			)
		},
		{ label: 'No dangling tracks or vias', points: 1, ...yes(!dangling, `${dangling} dangling`) },
		{ ...gerbersMatch(order?.fab), points: 4 },
		{ ...bomLinesOrderable(bom), points: 3 },
		{
			label: 'Fitted parts covered by BOM',
			points: 2,
			...(bom
				? counted(bom.required - bom.missing.length, bom.required, 'parts')
				: yes(false, 'No BOM'))
		},
		{ ...placementMatches(order?.placement), points: 2 },
		{ ...fabNotesOrderable(order?.needsFixes.fabNotes), points: 1 },
		{
			label: 'Original parts confirmed active',
			points: 1,
			...(order
				? counted(order.parts.active, order.parts.lines, 'priced lines')
				: yes(false, 'No BOM'))
		},
		{ label: 'Legend clearance and line width', points: 1, ...yes(!silk, `${silk} violations`) },
		{ ...deliverables(evidence.deliverables), points: 1 },
		{ ...models3d(board.parts.length, evidence.missing3dModels.count), points: 1 },
		{ ...silkscreenText(checkSilkscreen(board)), points: 1 }
	];
}
