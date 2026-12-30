import type { Board } from './board.ts';
import {
	bomLinesOrderable,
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
	supplierNumbers,
	yes
} from './checks.ts';
import { checkSilkscreen } from './layout-checks.ts';
import type { Check, Fatal } from './rubric.ts';

export type CommonEvidence = {
	erc: { errors: number };
	drc: {
		errors: number;
		unconnectedItems: number;
		byType: Record<string, number>;
		shorts: ReadonlyArray<ReadonlyArray<string>>;
	};
	needsFixes: {
		fabNotes: readonly string[];
		bomLines: { total: number; needingFixes: readonly string[] };
	};
	fab: { layersDiffering: readonly string[]; layersMissing: readonly string[] };
	placement: Record<string, readonly unknown[]>;
	deliverables: Record<string, boolean>;
	suppliers: { lines: number; linesWithValidNumber: number };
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

	return [
		integrity(noShorts(drc), 8),
		integrity(noUnconnected(drc), 6),
		{ ...drcErrors(drc), points: 5 },
		{ ...schematicErc(evidence.erc), points: 3 },
		{ ...gerbersMatch(order?.fab), points: 5 },
		{ ...bomLinesOrderable(order?.needsFixes.bomLines), points: 4 },
		{ ...placementMatches(order?.placement), points: 2 },
		{ ...fabNotesOrderable(order?.needsFixes.fabNotes), points: 2 },
		{ ...supplierNumbers(order?.suppliers), points: 2 },
		{ ...deliverables(evidence.deliverables), points: 1 },
		{ ...models3d(board.parts.length, evidence.missing3dModels.count), points: 1 },
		{ ...silkscreenText(checkSilkscreen(board)), points: 1 }
	];
}
