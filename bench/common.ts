import type { Board } from './board.ts';
import { drcErrors, noShorts, noUnconnected, type Drc } from './checks.ts';
import { emcChecks } from './emc.ts';
import type { Check, Fatal, Severity } from './rubric.ts';
import { converterFaults } from './tasks/pd-hub/converters.ts';
import { interfaceFaults } from './tasks/pd-hub/interfaces.ts';
import { reviewedBoard } from './tasks/pd-hub/review.ts';
import { deviceFaults } from './tasks/rp2350-devboard/devices.ts';
import { supplyFaults } from './tasks/usb-nvme/supply.ts';

export type CommonEvidence = {
	missingRelease?: string;
	erc: { errors: number };
	drc: Drc & { schematicParityIssues?: number; unconnectedItems: number };
	deliverables?: Record<string, boolean>;
	parts?: { lines: number; active: number };
	missing3dModels?: { count: number };
	needsFixes?: {
		fabNotes: readonly string[];
		bomLines: {
			total: number;
			needingFixes: readonly string[];
			required: number;
			missing: readonly string[];
		};
	};
	fab?: { layersDiffering: readonly string[]; layersMissing: readonly string[] };
	placement?: Record<string, readonly unknown[]>;
};

function scored(points: number, finding: Fatal, severity?: Severity): Check {
	return { ...finding, points, share: Number(finding.status === 'passed'), severity };
}

function isolation(drc: Drc): Check {
	const supply =
		/(?:^|\/)\+?(?:USB_VBUS|VBUS|VBAT|VSYS|VIN|VCC|VDD|(?:VCC_|VDD_)?\d+V\d*|\d+\.\d+V)$/i;

	const supplyShort = drc.shorts.some(
		(nets) =>
			nets.some((net) => /(?:^|\/)(?:[ADP]?GND|VSS)$/i.test(net)) &&
			nets.some((net) => supply.test(net))
	);

	// KiCad can report a short as zero clearance. Both violate the same isolation requirement.
	const shorts = noShorts(drc);
	const gaps = drc.byType.clearance;
	const findings = shorts.status === 'failed' ? [shorts.detail] : [];

	if (gaps) findings.push(`${gaps} clearance violations`);

	return scored(
		5,
		issues('Copper isolation', findings, 'No shorts or clearance violations.'),
		supplyShort ? 'catastrophic' : 'major'
	);
}

function issues(label: string, findings: string[] | undefined, clean: string): Fatal {
	if (!findings) return { label, status: 'unverified', detail: 'No comparison available.' };

	return {
		label,
		status: findings.length ? 'failed' : 'passed',
		detail: findings.join('; ') || clean
	};
}

function fabrication({ fab, needsFixes }: CommonEvidence): Fatal {
	const label = 'Fabrication layers and order instructions';

	if (!fab || !needsFixes)
		return { label, status: 'unverified', detail: 'No fabrication comparison.' };

	const findings = [...needsFixes.fabNotes];

	for (const [problem, layers] of [
		['Missing', fab.layersMissing],
		['Different', fab.layersDiffering]
	] as const) {
		const production = layers.filter((layer) => !layer.endsWith('.Silkscreen'));

		if (production.length) findings.push(`${problem}: ${production.join(', ')}`);
	}

	return issues(label, findings, 'Production layers match. No order corrections recorded.');
}

function sourcing({ needsFixes }: CommonEvidence, bare: Set<string>): Fatal {
	const label = 'BOM covers fitted parts with consistent quantities and part numbers';
	const lines = needsFixes?.bomLines;

	if (!lines?.total || !lines.required)
		return { label, status: 'unverified', detail: 'No fitted parts or BOM lines compared.' };

	const missing = lines.missing.filter((ref) => !bare.has(ref));
	const findings = [];

	if (missing.length) findings.push(`Missing: ${missing.join(', ')}`);

	if (lines.needingFixes.length) findings.push(`Correct: ${lines.needingFixes.join('; ')}`);

	return issues(label, findings, `${lines.total} lines checked, no missing fitted parts.`);
}

function placement({ placement: report }: CommonEvidence, bare: Set<string>): Fatal {
	const label = 'Placement references, sides and positions agree';

	// Rotation zero depends on the placement library, not just the KiCad footprint.
	const checks = [
		'smdPartsMissing',
		'refsNotOnBoard',
		'duplicateRefs',
		'wrongSide',
		'positionOffByMoreThanHalfMm'
	];

	const findings = [];

	for (const key of checks) {
		const entries = report?.[key];

		if (!entries?.length) continue;

		if (key === 'positionOffByMoreThanHalfMm') {
			findings.push(`${entries.length} positions off by more than 0.5 mm`);
			continue;
		}

		const fitted = entries.map(String).filter((ref) => !bare.has(ref));

		if (fitted.length) findings.push(`${key}: ${fitted.join(', ')}`);
	}

	const complete = checks.every((key) => report?.[key]);

	return issues(
		label,
		complete || findings.length ? findings : undefined,
		'All compared placements agree.'
	);
}

export function commonChecks(evidence: CommonEvidence, board: Board, runId?: string): Check[] {
	const { drc, erc, missingRelease } = evidence;

	const release = (finding: Fatal, file: string): Fatal =>
		missingRelease
			? { label: finding.label, status: 'failed', detail: `${missingRelease} Missing ${file}.` }
			: finding;

	const bare = new Set(
		board.footprints
			.filter(({ libId }) => /Fiducial|MountingHole|Tag-Connect_TC\d+/i.test(libId))
			.map(({ ref }) => ref)
	);

	const parity = drc.schematicParityIssues;

	const agreement = issues(
		'Schematic and board agree',
		parity === undefined ? undefined : parity ? [`${parity} differences`] : [],
		'No differences reported by KiCad.'
	);

	const faults = erc.errors ? [`${erc.errors} ERC errors`] : [];

	for (const check of [converterFaults, interfaceFaults, deviceFaults, supplyFaults]) {
		faults.push(...check(board));
	}

	const electrical = issues(
		'Schematic ERC and IC pin checks',
		faults,
		'ERC and IC pin checks passed.'
	);

	const review =
		!evidence.needsFixes && drc.unconnectedItems ? reviewedBoard(board, runId) : undefined;

	return [
		isolation(drc),
		scored(5, noUnconnected(drc), 'major'),
		{ ...drcErrors(drc), points: 4 },
		scored(2, agreement),
		scored(1, electrical),
		scored(3, release(fabrication(evidence), 'production layers and drill files'), 'major'),
		scored(3, release(sourcing(evidence, bare), 'bill of materials')),
		scored(2, release(placement(evidence, bare), 'component placement data')),
		...emcChecks(board, review?.openGrounds)
	];
}
