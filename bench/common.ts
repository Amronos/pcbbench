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
import { emcChecks } from './emc.ts';
import { checkSilkscreen } from './layout-checks.ts';
import type { Check, Fatal } from './rubric.ts';

type Inspection = {
	erc: { errors: number };
	drc: {
		errors: number;
		schematicParityIssues?: number;
		unconnectedItems: number;
		byType: Record<string, number>;
		shorts: ReadonlyArray<ReadonlyArray<string>>;
	};
	deliverables: Record<string, boolean>;
	missing3dModels: { count: number };
};

export type CommonEvidence = Inspection & {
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
	parts: { lines: number; active: number };
};

const integrity = (finding: Fatal, points: number): Check => ({
	...finding,
	points,
	share: finding.status === 'passed' ? 1 : 0
});

function supplyShort(shorts: Inspection['drc']['shorts']) {
	return shorts.some(
		(nets) =>
			nets.some((net) => /(?:^|\/)GND$/i.test(net)) &&
			nets.some((net) => /(?:^|\/)\+?(?:VBUS|VBAT|VSYS|VCC|VDD|\d+V\d*)$/i.test(net))
	);
}

function schematicParity(issues: number | undefined): Fatal {
	const label = 'Schematic and board agree';

	if (issues === undefined)
		return { label, status: 'unverified', detail: 'The KiCad report has no schematic comparison.' };

	return {
		label,
		status: issues === 0 ? 'passed' : 'failed',
		detail: `KiCad found ${issues} ${issues === 1 ? 'difference' : 'differences'}.`
	};
}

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
		...emcChecks(board),
		{
			...integrity(noShorts(drc), 4),
			severity: supplyShort(drc.shorts) ? 'catastrophic' : 'major'
		},
		integrity(noUnconnected(drc), 3),
		{ ...drcErrors(drc), points: 2 },
		{ ...schematicErc(evidence.erc), points: 1 },
		integrity(schematicParity(drc.schematicParityIssues), 0.5),
		{ label: 'No dangling tracks or vias', points: 0.5, ...yes(!dangling, `${dangling} dangling`) },
		{ ...gerbersMatch(order?.fab), points: 2 },
		{ ...bomLinesOrderable(bom), points: 1.5 },
		{
			label: 'Fitted parts covered by BOM',
			points: 1,
			...(bom
				? counted(bom.required - bom.missing.length, bom.required, 'parts')
				: yes(false, 'No BOM'))
		},
		{ ...placementMatches(order?.placement), points: 1 },
		{ ...fabNotesOrderable(order?.needsFixes.fabNotes), points: 0.5 },
		{
			label: 'Original parts confirmed active',
			points: 1,
			...(order
				? counted(order.parts.active, order.parts.lines, 'priced lines')
				: yes(false, 'No BOM'))
		},
		{ label: 'Legend clearance and line width', points: 0.5, ...yes(!silk, `${silk} violations`) },
		{ ...deliverables(evidence.deliverables), points: 0.5 },
		{ ...models3d(board.parts.length, evidence.missing3dModels.count), points: 0.5 },
		{ ...silkscreenText(checkSilkscreen(board)), points: 0.5 }
	];
}
