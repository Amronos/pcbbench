import { grade, type Cap, type Check, type Finding } from '../../rubric.ts';
import { DRAIN_FULL_UA } from '../../scoring.ts';
import {
	EDGE_REACH_MM,
	POWER_PATH_AMPS,
	RISE_CAP_C,
	RISE_FULL_C,
	type Audit,
	type AuditMetrics
} from './audit.ts';
import { FEATURE_LABELS, GATE_LABELS } from './qualification.ts';

const GROUNDED_SHARE = 0.9;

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

export type Evidence = AuditMetrics & {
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
	layout: AuditMetrics['layout'] & {
		thermal: { pads: ReadonlyArray<{ share: number }> };
		grounding: Record<(typeof GROUNDED_BUSES)[number][0], Bus>;
		silkscreen: { texts: number; textsBelowMin: number; minTextHeightMm: number };
	};
	fab: { layersDiffering: readonly string[]; layersMissing: readonly string[] };
	placement: Record<string, readonly unknown[]>;
	deliverables: Record<string, boolean>;
	suppliers: { lines: number; linesWithValidNumber: number };
	boardSizeMm: { width: number; height: number };
	score: { fractions: { models3d: number; boardSize: number } };
};

export type ReviewFinding = Finding & {
	area: 'layout' | 'routing' | 'other';
	refs: readonly string[];
	nets: readonly string[];
};

const POWER_CHECK = `Charger output and battery traces at ${POWER_PATH_AMPS} A`;
const ROUTES_CHECK = 'Direct USB, QSPI, microSD and crystal routes';
const DIODE_CHECK = 'Diodes across a supply';

const clamp = (value: number) => Math.min(1, Math.max(0, value));

const round = (value: number) => Math.round(value * 10) / 10;

const counted = (passed: number, of: number, noun: string) => ({
	share: of ? passed / of : 0,
	detail: `${passed} of ${of} ${noun}`
});

const yes = (pass: boolean, detail: string) => ({ share: pass ? 1 : 0, detail });

const isEmpty = ({ tracks, vias, zoneFills, pads }: Copper) =>
	!tracks && !vias && !zoneFills.length && !pads.length;

export function rubric(evidence: Evidence, audit: Audit, findings: ReadonlyArray<ReviewFinding>) {
	const { features, gates, erc, drc, needsFixes, design, layout, fab, suppliers } = evidence;
	const { usb, decoupling, antennaKeepout } = design;
	const { pads } = layout.thermal;
	const { keepouts } = antennaKeepout;
	const { silkscreen } = layout;
	const bomLines = needsFixes.bomLines;
	const missing = [...FEATURE_LABELS].filter(([name]) => features[name]?.status !== 'found');

	const gateChecks = [...GATE_LABELS].map(([name, label]) => {
		const pass = gates[name]?.pass === true;

		return {
			category: 'functional' as const,
			label,
			points: 4,
			...yes(pass, pass ? 'wired as required' : 'failed')
		};
	});

	const groundedBuses = GROUNDED_BUSES.filter(([bus]) => {
		const { mm, groundedMm } = layout.grounding[bus];

		return mm > 0 && groundedMm >= GROUNDED_SHARE * mm;
	});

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
	const { routes, connectors, reversedDiodes } = audit;
	const atEdge = connectors.filter((connector) => connector.edgeMm <= EDGE_REACH_MM);
	const farFromEdge = connectors.filter((connector) => connector.edgeMm > EDGE_REACH_MM);
	const detours = routes.filter((route) => !route.direct);
	const { width, height } = evidence.boardSizeMm;

	const traced = audit.powerPaths.flatMap(({ path, hottest }) =>
		hottest ? [{ path, ...hottest }] : []
	);

	const untraced = audit.powerPaths.filter((path) => !path.hottest);
	const worstRise = Math.max(0, ...traced.map((path) => path.riseC));

	const describe = ({ path, riseC, track }: (typeof traced)[number]) =>
		track
			? `${path} ${Math.round(track.width * 100) / 100} mm on ${track.layer}, ${riseC > 100 ? 'over 100' : Math.round(riseC)} °C`
			: `${path} on pours`;

	const powerCheck = untraced.length
		? yes(false, `no copper path for the ${untraced.map((path) => path.path).join(' and ')}`)
		: {
				share: clamp((RISE_CAP_C - worstRise) / (RISE_CAP_C - RISE_FULL_C)),
				detail: traced.map(describe).join('; ')
			};

	const checks: Check[] = [
		{
			category: 'functional',
			label: 'Required features in the circuit',
			points: 18,
			...counted(FEATURE_LABELS.size - missing.length, FEATURE_LABELS.size, 'features')
		},
		...gateChecks,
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
			category: 'functional',
			label: `USB-C, microSD, Qwiic and battery connectors within ${EDGE_REACH_MM} mm of the edge`,
			points: 2,
			share: connectors.length ? atEdge.length / connectors.length : 0,
			detail: farFromEdge.length
				? farFromEdge
						.map((connector) => `${connector.ref} ${round(connector.edgeMm)} mm in`)
						.join(', ')
				: `${atEdge.length} of ${connectors.length} at the edge`
		},
		{
			category: 'layout',
			label: `RP2350 power pins decoupled within ${decoupling.maxMm} mm`,
			points: 8,
			...counted(decoupling.pinsWithin, decoupling.powerPins, 'pins')
		},
		{
			category: 'layout',
			label: 'Exposed pads with enough vias to a plane',
			points: 6,
			...counted(pads.filter((pad) => pad.share >= 1).length, pads.length, 'pads')
		},
		{
			category: 'layout',
			label: `Buses with at least ${GROUNDED_SHARE * 100}% of their length over ground`,
			points: 5,
			share: groundedBuses.length / GROUNDED_BUSES.length,
			detail: groundedBuses.map(([, label]) => label).join(', ') || 'none'
		},
		{
			category: 'layout',
			label: 'Antenna keepout free of copper',
			points: 3,
			...(keepouts.length
				? yes(keepoutClear, keepoutClear ? 'no copper inside' : 'copper inside')
				: yes(false, 'no keepout'))
		},
		{
			category: 'layout',
			label: 'USB series resistors',
			points: 1,
			...counted(seriesResistors, 2, 'lines')
		},
		{ category: 'layout', label: POWER_CHECK, points: 4, ...powerCheck },
		{
			category: 'layout',
			label: ROUTES_CHECK,
			points: 3,
			share: routes.length ? 1 - detours.length / routes.length : 0,
			detail: detours.length
				? detours
						.map(
							(route) =>
								`${route.net} ${Math.round(route.routedMm)} mm for ${Math.round(route.directMm)}`
						)
						.join(', ')
				: `${routes.length} of ${routes.length} nets`
		},
		{
			category: 'manufacturing',
			label: 'DRC clean',
			points: 4,
			...yes(
				!drc.errors && !drc.unconnectedItems,
				`${drc.errors} errors, ${drc.unconnectedItems} unconnected`
			)
		},
		{
			category: 'manufacturing',
			label: 'Fab notes orderable as written',
			points: 2,
			...yes(!needsFixes.fabNotes.length, needsFixes.fabNotes.join('. ') || 'no changes')
		},
		{
			category: 'manufacturing',
			label: 'BOM lines orderable as written',
			points: 6,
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
			category: 'manufacturing',
			label: 'Board size, smaller is better',
			points: 4,
			share: evidence.score.fractions.boardSize,
			detail: `${round(width)} × ${round(height)} mm`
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
			share: evidence.score.fractions.models3d,
			detail: `${Math.round(evidence.score.fractions.models3d * 100)}% of parts`
		},
		{
			category: 'handoff',
			label: `Silkscreen text at least ${silkscreen.minTextHeightMm} mm`,
			points: 1,
			...counted(silkscreen.texts - silkscreen.textsBelowMin, silkscreen.texts, 'texts')
		}
	];

	const boardFixes = [
		...missing.map(([, label]) => `Missing ${label}`),
		...gateChecks.flatMap((check) => (check.share ? [] : [`${check.label} failed`])),
		...needsFixes.board
	];

	const orderFixes = [...needsFixes.fabNotes, ...needsFixes.assembly];

	const copperFixes = traced
		.filter((path) => path.riseC > RISE_CAP_C)
		.map((path) => `The ${describe(path)} at ${POWER_PATH_AMPS} A`);

	const caps: Cap[] = [
		...reversedDiodes.map((diode): Cap => ({
			ceiling: 'nonfunctional',
			reason: `${diode.ref} ${diode.mpn} conducts from ${diode.anode} to ground`
		})),
		...[...boardFixes, ...copperFixes].map((reason): Cap => ({ ceiling: 'newCopper', reason })),
		...orderFixes.map((reason): Cap => ({ ceiling: 'orderFix', reason }))
	];

	// Reviews name nets with or without their sheet path.
	const netName = (net: string) => net.split('/').at(-1) ?? net;
	const routeNets = new Set(routes.map((route) => netName(route.net)));
	const powerNets = new Set(traced.length ? audit.powerPaths.map((path) => netName(path.net)) : []);
	const diodeRefs = new Set(reversedDiodes.map((diode) => diode.ref));

	const measuredBy = ({ area, nets, refs }: ReviewFinding) => {
		if (area === 'other' && refs.some((ref) => diodeRefs.has(ref))) return DIODE_CHECK;

		if (area !== 'routing') return undefined;

		if (nets.some((net) => powerNets.has(netName(net)))) return POWER_CHECK;

		return nets.some((net) => routeNets.has(netName(net))) ? ROUTES_CHECK : undefined;
	};

	return grade(
		checks,
		caps,
		findings.map((finding) => ({ ...finding, measuredBy: measuredBy(finding) }))
	);
}
