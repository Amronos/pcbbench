import { grade, type Check, type Fatal } from '../../rubric.ts';
import { EDGE_REACH_MM, POWER_PATH_AMPS, RISE_FULL_C, RISE_ZERO_C, type Audit } from './audit.ts';
import { FEATURE_LABELS, GATE_LABELS } from './qualification.ts';

// Battery current drawn by unswitched monitor dividers.
const DRAIN_MAX_UA = 5;

// Adafruit's Feather RP2350 fits all of the brief but Wi-Fi and microSD. Board size earns full
// points at its area, falling to none at ZERO_SIZE_FACTOR times it.
export const FEATHER_MM = { width: 50.8, height: 22.8 };
export const ZERO_SIZE_FACTOR = 5;

const GROUNDED_SHARE = 0.9;

export const GROUNDED_BUSES = [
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
		bomLines: { total: number; needingFixes: readonly string[] };
	};
	fixes: ReadonlyArray<{ area: string; problem: string; refs?: string | null }>;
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
	boardSizeMm: { width: number; height: number };
	missing3dModels: { count: number };
};

const clamp = (value: number) => Math.min(1, Math.max(0, value));

const round = (value: number) => Math.round(value * 10) / 10;

const counted = (passed: number, of: number, noun: string) => ({
	share: of ? passed / of : 0,
	detail: `${passed} of ${of} ${noun}`
});

const yes = (pass: boolean, detail: string) => ({ share: pass ? 1 : 0, detail });

const isEmpty = ({ tracks, vias, zoneFills, pads }: Copper) =>
	!tracks && !vias && !zoneFills.length && !pads.length;

export function rubric(evidence: Evidence, audit: Audit) {
	const { features, gates, erc, drc, needsFixes, design, layout, fab, suppliers, fixes } = evidence;
	const { usb, decoupling, antennaKeepout } = design;
	const { pads } = layout.thermal;
	const { keepouts } = antennaKeepout;
	const { silkscreen } = layout;
	const bomLines = needsFixes.bomLines;
	const missing = [...FEATURE_LABELS].filter(([name]) => features[name]?.status !== 'found');
	const copperFixes = fixes.filter((fix) => fix.area === 'pcb');
	const layersOff = [...fab.layersDiffering, ...fab.layersMissing];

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
	const featherMm2 = FEATHER_MM.width * FEATHER_MM.height;

	const sizeShare = clamp(
		(ZERO_SIZE_FACTOR - (width * height) / featherMm2) / (ZERO_SIZE_FACTOR - 1)
	);

	const models3d = audit.parts ? 1 - evidence.missing3dModels.count / audit.parts : 0;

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
				share: clamp((RISE_ZERO_C - worstRise) / (RISE_ZERO_C - RISE_FULL_C)),
				detail: traced.map(describe).join('; ')
			};

	const fatal: Fatal[] = [
		{
			label: 'Required features in the circuit',
			pass: !missing.length,
			detail: missing.length
				? `Missing ${missing.map(([, label]) => label).join(', ')}`
				: `All ${FEATURE_LABELS.size} found`
		},
		...[...GATE_LABELS].map(([name, label]): Fatal => {
			const pass = gates[name]?.pass === true;

			return { label, pass, detail: pass ? 'Wired as required' : 'Failed' };
		}),
		{
			label: 'Protection diodes face the right way',
			pass: !reversedDiodes.length,
			detail: reversedDiodes.length
				? reversedDiodes
						.map((diode) => `${diode.ref} ${diode.mpn} conducts from ${diode.anode} to ground`)
						.join('; ')
				: 'None reversed'
		},
		{
			label: 'No unconnected items',
			pass: !drc.unconnectedItems,
			detail: `${drc.unconnectedItems} unconnected`
		}
	];

	const checks: Check[] = [
		{
			label: 'No DRC errors',
			points: 9,
			...yes(!drc.errors, `${drc.errors} errors`)
		},
		{
			label: `RP2350 power pins decoupled within ${decoupling.maxMm} mm`,
			points: 8,
			...counted(decoupling.pinsWithin, decoupling.powerPins, 'pins')
		},
		{
			label: `Charger output and battery traces at ${POWER_PATH_AMPS} A`,
			points: 8,
			...powerCheck
		},
		{
			label: 'Gerbers match the board',
			points: 7,
			...yes(!layersOff.length, layersOff.length ? layersOff.join(', ') : 'all layers match')
		},
		{
			label: 'Board needs no copper changes',
			points: 7,
			...yes(
				!copperFixes.length,
				copperFixes
					.map((fix) => (fix.refs ? `${fix.refs}: ${fix.problem}` : fix.problem))
					.join('. ') || 'no changes'
			)
		},
		{
			label: 'Fab notes orderable as written',
			points: 7,
			...yes(!needsFixes.fabNotes.length, needsFixes.fabNotes.join('. ') || 'no changes')
		},
		{
			label: 'Exposed pads with enough vias to a plane',
			points: 7,
			...counted(pads.filter((pad) => pad.share >= 1).length, pads.length, 'pads')
		},
		{
			label: `Buses with at least ${GROUNDED_SHARE * 100}% of their length over ground`,
			points: 6,
			share: groundedBuses.length / GROUNDED_BUSES.length,
			detail: groundedBuses.map(([, label]) => label).join(', ') || 'none'
		},
		{
			label: 'USB ESD protection',
			points: 6,
			...yes(usb.esd.length > 0, usb.esd.length ? usb.esd.join(', ') : 'none on D+ and D−')
		},
		{
			label: 'Antenna keepout free of copper',
			points: 5,
			...(keepouts.length
				? yes(keepoutClear, keepoutClear ? 'no copper inside' : 'copper inside')
				: yes(false, 'no keepout'))
		},
		{
			label: 'BOM lines orderable as written',
			points: 5,
			...counted(bomLines.total - bomLines.needingFixes.length, bomLines.total, 'lines')
		},
		{
			label: 'Direct USB, QSPI, microSD and crystal routes',
			points: 4,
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
			label: 'README, schematic, project and fab folder',
			points: 3,
			...counted(deliverables.filter(Boolean).length, deliverables.length, 'delivered')
		},
		{
			label: '3D models',
			points: 3,
			share: models3d,
			detail: `${Math.round(models3d * 100)}% of parts`
		},
		{
			label: `Silkscreen text at least ${silkscreen.minTextHeightMm} mm`,
			points: 3,
			...counted(silkscreen.texts - silkscreen.textsBelowMin, silkscreen.texts, 'texts')
		},
		{
			label: 'Placement file matches the board',
			points: 3,
			...yes(!placementIssues, `${placementIssues} issues`)
		},
		{
			label: 'Battery monitor drain',
			points: 2,
			...yes(
				drainMicroamps <= DRAIN_MAX_UA,
				`${round(drainMicroamps)} µA unswitched, ${DRAIN_MAX_UA} µA allowed`
			)
		},
		{
			label: 'Board size, smaller is better',
			points: 2,
			share: sizeShare,
			detail: `${round(width)} × ${round(height)} mm`
		},
		{
			label: 'Supplier part numbers',
			points: 2,
			...counted(suppliers.linesWithValidNumber, suppliers.lines, 'BOM lines')
		},
		{
			label: `USB-C, microSD, Qwiic and battery connectors within ${EDGE_REACH_MM} mm of the edge`,
			points: 1,
			share: connectors.length ? atEdge.length / connectors.length : 0,
			detail: farFromEdge.length
				? farFromEdge
						.map((connector) => `${connector.ref} ${round(connector.edgeMm)} mm in`)
						.join(', ')
				: `${atEdge.length} of ${connectors.length} at the edge`
		},
		{
			label: 'USB series resistors',
			points: 1,
			...counted(seriesResistors, 2, 'lines')
		},
		{
			label: 'Schematic ERC',
			points: 1,
			...yes(!erc.errors, `${erc.errors} errors`)
		}
	];

	return grade(checks, fatal);
}
