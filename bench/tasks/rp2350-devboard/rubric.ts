import { grade, type Cap, type Check, type Finding } from '../../rubric.ts';
import { DRAIN_FULL_UA } from '../../scoring.ts';
import { FEATURE_LABELS, GATE_LABELS } from './qualification.ts';

// A high-speed bus counts as referenced when this share of its track length runs over ground.
export const GROUNDED_SHARE = 0.9;

const GROUNDED_BUSES = [
	['usb', 'USB'],
	['qspi', 'QSPI'],
	['microSd', 'microSD']
] as const;

type Copper = {
	tracks: number;
	vias: number;
	zoneFills: readonly string[];
	pads: readonly string[];
};

type Bus = { mm: number; groundedMm: number };

export type Evidence = {
	features: Record<string, { status: string }>;
	gates: Record<string, { pass: boolean }>;
	erc: { errors: number };
	drc: { errors: number; unconnectedItems: number };
	needsFixes: {
		fabNotes: readonly string[];
		board: readonly string[];
		assembly: readonly string[];
		bomLines: { total: number; needingFixes: readonly string[] };
	};
	design: {
		decoupling: { pinsWithin: number; powerPins: number; maxMm: number };
		usb: { dPlusNets: readonly string[]; dMinusNets: readonly string[]; esd: readonly string[] };
		battery: {
			dividers: ReadonlyArray<{ microampsAtFullCharge: number; switchedBy: string | null }>;
		};
		antennaKeepout: { keepouts: ReadonlyArray<{ copperInside: Copper }> };
	};
	layout: {
		thermal: { pads: ReadonlyArray<{ share: number }> };
		grounding: Record<(typeof GROUNDED_BUSES)[number][0], Bus>;
		silkscreen: { texts: number; textsBelowMin: number; minTextHeightMm: number };
	};
	fab: { layersDiffering: readonly string[]; layersMissing: readonly string[] };
	placement: Record<string, readonly unknown[]>;
	deliverables: Record<string, boolean>;
	suppliers: { lines: number; linesWithValidNumber: number };
	// The share of placed parts with a 3D model, which bench/score.ts measures.
	models3dShare: number;
};

const counted = (passed: number, of: number, noun: string) => ({
	share: of ? passed / of : 0,
	detail: `${passed} of ${of} ${noun}`
});

const yes = (pass: boolean, detail: string) => ({ share: pass ? 1 : 0, detail });

const isEmpty = ({ tracks, vias, zoneFills, pads }: Copper) =>
	!tracks && !vias && !zoneFills.length && !pads.length;

export function rubric(evidence: Evidence, findings: ReadonlyArray<Finding>) {
	const { features, gates, erc, drc, needsFixes, design, layout, fab, suppliers } = evidence;
	const { usb, decoupling, antennaKeepout } = design;
	const { pads } = layout.thermal;
	const { keepouts } = antennaKeepout;
	const { silkscreen } = layout;
	const bomLines = needsFixes.bomLines;
	const found = [...FEATURE_LABELS.keys()].filter((name) => features[name]?.status === 'found');
	const missing = [...FEATURE_LABELS].filter(([name]) => !found.includes(name));
	const failedGates = [...GATE_LABELS].filter(([name]) => !gates[name]?.pass);

	const groundedBuses = GROUNDED_BUSES.filter(
		([bus]) => layout.grounding[bus].groundedMm >= GROUNDED_SHARE * layout.grounding[bus].mm
	);

	const drainMicroamps = design.battery.dividers
		.filter((divider) => !divider.switchedBy)
		.reduce((total, divider) => total + divider.microampsAtFullCharge, 0);

	const seriesResistors = [usb.dPlusNets, usb.dMinusNets].filter((nets) => nets.length > 1).length;

	const placementIssues = Object.values(evidence.placement).reduce(
		(total, list) => total + list.length,
		0
	);

	const deliverables = Object.values(evidence.deliverables);
	const keepoutClear = keepouts.every((keepout) => isEmpty(keepout.copperInside));

	const checks: Check[] = [
		{
			category: 'functional',
			label: 'Required features in the circuit',
			points: 20,
			...counted(found.length, FEATURE_LABELS.size, 'features')
		},
		...[...GATE_LABELS].map(([name, label]) => ({
			category: 'functional' as const,
			label,
			points: 4,
			...yes(gates[name]?.pass === true, gates[name]?.pass ? 'wired as required' : 'failed')
		})),
		{
			category: 'functional',
			label: 'USB ESD protection',
			points: 3,
			...yes(usb.esd.length > 0, usb.esd.length ? usb.esd.join(', ') : 'none on D+ and D−')
		},
		{
			category: 'functional',
			label: 'Battery monitor drain',
			points: 3,
			...yes(
				drainMicroamps <= DRAIN_FULL_UA,
				`${Math.round(drainMicroamps * 10) / 10} µA unswitched, ${DRAIN_FULL_UA} µA allowed`
			)
		},
		{
			category: 'functional',
			label: 'Schematic ERC',
			points: 2,
			...yes(!erc.errors, `${erc.errors} errors`)
		},
		{
			category: 'layout',
			label: `RP2350 power pins decoupled within ${decoupling.maxMm} mm`,
			points: 10,
			...counted(decoupling.pinsWithin, decoupling.powerPins, 'pins')
		},
		{
			category: 'layout',
			label: 'Exposed pads with enough vias to a plane',
			points: 8,
			...counted(pads.filter((pad) => pad.share >= 1).length, pads.length, 'pads')
		},
		{
			category: 'layout',
			label: `Buses with ${GROUNDED_SHARE * 100}% of their length over ground`,
			points: 6,
			...counted(groundedBuses.length, GROUNDED_BUSES.length, 'buses'),
			detail: groundedBuses.map(([, label]) => label).join(', ') || 'none'
		},
		{
			category: 'layout',
			label: 'Antenna keepout free of copper',
			points: 4,
			...(keepouts.length
				? yes(keepoutClear, keepoutClear ? 'no copper inside' : 'copper inside')
				: yes(false, 'no keepout'))
		},
		{
			category: 'layout',
			label: 'USB series resistors',
			points: 2,
			...counted(seriesResistors, 2, 'lines')
		},
		{
			category: 'manufacturing',
			label: 'DRC clean',
			points: 5,
			...yes(
				!drc.errors && !drc.unconnectedItems,
				`${drc.errors} errors, ${drc.unconnectedItems} unconnected`
			)
		},
		{
			category: 'manufacturing',
			label: 'Fab notes orderable as written',
			points: 3,
			...yes(!needsFixes.fabNotes.length, needsFixes.fabNotes.join('. ') || 'no changes')
		},
		{
			category: 'manufacturing',
			label: 'BOM lines orderable as written',
			points: 8,
			...counted(bomLines.total - bomLines.needingFixes.length, bomLines.total, 'lines')
		},
		{
			category: 'manufacturing',
			label: 'Gerbers match the board',
			points: 2,
			...yes(
				!fab.layersDiffering.length && !fab.layersMissing.length,
				`${fab.layersDiffering.length + fab.layersMissing.length} layers off`
			)
		},
		{
			category: 'manufacturing',
			label: 'Placement file matches the board',
			points: 2,
			...yes(!placementIssues, `${placementIssues} issues`)
		},
		{
			category: 'handoff',
			label: 'README, schematic, project and fab folder',
			points: 4,
			...counted(deliverables.filter(Boolean).length, deliverables.length, 'delivered')
		},
		{
			category: 'handoff',
			label: 'Supplier part numbers',
			points: 3,
			...counted(suppliers.linesWithValidNumber, suppliers.lines, 'BOM lines')
		},
		{
			category: 'handoff',
			label: '3D models',
			points: 2,
			share: evidence.models3dShare,
			detail: `${Math.round(evidence.models3dShare * 100)}% of parts`
		},
		{
			category: 'handoff',
			label: `Silkscreen text at least ${silkscreen.minTextHeightMm} mm`,
			points: 1,
			...counted(silkscreen.texts - silkscreen.textsBelowMin, silkscreen.texts, 'texts')
		}
	];

	const caps: Cap[] = [
		...missing.map(([, label]) => ({ ceiling: 'newCopper' as const, reason: `Missing ${label}` })),
		...failedGates.map(([, label]) => ({
			ceiling: 'newCopper' as const,
			reason: `${label} failed`
		})),
		...needsFixes.board.map((reason) => ({ ceiling: 'newCopper' as const, reason })),
		...[...needsFixes.fabNotes, ...needsFixes.assembly].map((reason) => ({
			ceiling: 'orderFix' as const,
			reason
		}))
	];

	return grade(checks, caps, findings);
}
