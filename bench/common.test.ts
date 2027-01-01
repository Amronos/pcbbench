import { expect, test } from 'bun:test';
import { parseBoard } from './board.ts';
import { commonChecks, type CommonEvidence } from './common.ts';
import { emcChecks } from './emc.ts';

const board = parseBoard(`(kicad_pcb
	(footprint "Connector:Tag-Connect_TC2030-IDC-NL_2x03_P1.27mm_Vertical" (property "Reference" "J7"))
	(footprint "Fiducial:Fiducial_1mm_Mask2mm" (property "Reference" "FID1"))
	(footprint "R_0402" (property "Reference" "R1"))
)`);

const inspection = {
	erc: { errors: 0 },
	drc: { errors: 0, unconnectedItems: 0, schematicParityIssues: 0, byType: {}, shorts: [] }
};

const order = {
	...inspection,
	needsFixes: {
		fabNotes: [],
		bomLines: { total: 1, required: 2, missing: ['J7'], needingFixes: [] }
	},
	fab: { layersMissing: [], layersDiffering: ['F.Silkscreen'] },
	placement: {
		smdPartsMissing: ['FID1'],
		wrongSide: [],
		refsNotOnBoard: [],
		duplicateRefs: [],
		positionOffByMoreThanHalfMm: [],
		rotationDiffersFromBoard: ['R1']
	}
} satisfies CommonEvidence;

const emcLabels = new Set(emcChecks(board).map((check) => check.label));

const manufacturing = (evidence: CommonEvidence) =>
	commonChecks(evidence, board).filter((check) => !emcLabels.has(check.label));

function failures(drc: Partial<CommonEvidence['drc']>) {
	return manufacturing({ ...order, drc: { ...inspection.drc, ...drc } }).filter(
		(check) => check.status === 'failed'
	);
}

test('bare debug pads, fiducials, legend differences and rotation conventions need no correction', () => {
	const checks = manufacturing(order);
	expect(checks.reduce((sum, check) => sum + check.points * check.share, 0)).toBe(25);
	expect(commonChecks(order, board).reduce((sum, check) => sum + check.points, 0)).toBe(30);
});

test('an absent release fails all three factory handoff checks', () => {
	const checks = manufacturing({ ...inspection, missingRelease: 'No files in fab/.' });
	expect(checks.filter((check) => check.status === 'failed')).toMatchObject([
		{
			points: 3,
			severity: 'major',
			detail: 'No files in fab/. Missing production layers and drill files.'
		},
		{ points: 3, detail: 'No files in fab/. Missing bill of materials.' },
		{ points: 2, detail: 'No files in fab/. Missing component placement data.' }
	]);
});

test('placement can be verified without a BOM comparison', () => {
	const checks = manufacturing({ ...inspection, placement: order.placement });
	expect(checks.filter((check) => check.status === 'unverified')).toHaveLength(2);
	expect(checks.find((check) => check.label.startsWith('Placement'))?.status).toBe('passed');
});

test('missing measurements alone do not establish that files are absent', () => {
	const checks = manufacturing(inspection).filter((check) => check.status !== 'passed');
	expect(checks).toHaveLength(3);

	for (const check of checks) expect(check).toMatchObject({ status: 'unverified', share: 0 });
});

test('a short also reported as a crossing and zero clearance loses one check', () => {
	const contact = { errors: 2, byType: { tracks_crossing: 1, clearance: 1 } };
	expect(failures({ ...contact, shorts: [['/port/VBUS', 'GND']] })).toMatchObject([
		{ severity: 'catastrophic', share: 0 }
	]);
	expect(failures({ ...contact, shorts: [['VBUS_SENSE', 'GND']] })).toMatchObject([
		{ severity: 'major' }
	]);
});

test('independent fabrication defects survive an electrical short, repeated drill gaps count once', () => {
	expect(
		failures({
			errors: 65,
			byType: { shorting_items: 1, hole_to_hole: 64 },
			shorts: [['D+', 'D-']]
		})
	).toMatchObject([{ severity: 'major' }, { severity: 'major', detail: 'hole_to_hole: 64' }]);
	expect(failures({ errors: 1, byType: { invalid_outline: 1 } })).toMatchObject([
		{ severity: 'fundamental' }
	]);
});

test('a real missing part, wrong side and stale copper each need a different fix', () => {
	const checks = manufacturing({
		...order,
		needsFixes: {
			...order.needsFixes,
			bomLines: { ...order.needsFixes.bomLines, missing: ['R1'] }
		},
		placement: { ...order.placement, wrongSide: ['R1'] },
		fab: { layersMissing: [], layersDiffering: ['In1.Cu'] }
	});

	expect(checks.filter((check) => check.status === 'failed')).toMatchObject([
		{ severity: 'major', detail: 'Different: In1.Cu' },
		{ detail: 'Missing: R1' },
		{ detail: 'wrongSide: R1' }
	]);
});
