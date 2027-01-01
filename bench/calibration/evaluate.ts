import { Effect } from 'effect';
import type { Board } from '../board.ts';
import type { BomLine } from '../bom.ts';
import { round } from '../geometry.ts';
import { audit } from '../tasks/rp2350-devboard/audit.ts';
import { CIRCUIT_LABELS } from '../tasks/rp2350-devboard/circuit.ts';
import { checkGates } from '../tasks/rp2350-devboard/gates.ts';
import { checkLayout } from '../tasks/rp2350-devboard/layout.ts';
import {
	checkDecoupling,
	checkUsb,
	type Features,
	type Rp2350Run
} from '../tasks/rp2350-devboard/measure.ts';
import { GATE_LABELS } from '../tasks/rp2350-devboard/qualification.ts';
import { busReturns, rubric, type Evidence } from '../tasks/rp2350-devboard/rubric.ts';
import type { DrcSummary } from './drc.ts';
import { referencePaths, type Reference } from './references.ts';

// Minimal boards lack some peripherals, order files and render reviews.
const SCORED = [
	'DRC errors',
	'Copper isolation',
	GATE_LABELS.get('crystal')!,
	'RP2350 power pins decoupled',
	'Exposed pads with enough vias',
	GATE_LABELS.get('buttons')!,
	'Direct USB, QSPI and crystal routes',
	'USB signal return paths',
	'QSPI signal return paths',
	'microSD signal return paths',
	'USB connector grounding',
	'USB clamp layout'
];

export const FATAL = {
	crystal: GATE_LABELS.get('crystal')!,
	diodes: 'Protection diodes face the right way',
	shorts: 'No shorts',
	unconnected: 'No unconnected items'
};

const fatalLabels = Object.values(FATAL);

const absent = { status: 'needsReview', refs: [] };

// Reference boards have no agent BOM. Use the published MPNs, one line per part.
function referenceRun(board: Board, reference: Reference, drc: DrcSummary): Rp2350Run {
	const byReference = new Map(board.footprints.map((footprint) => [footprint.ref, footprint]));
	const paths = referencePaths(reference);

	const lines: BomLine[] = board.parts.map((part) => ({
		refs: part.ref,
		qty: 1,
		mpn: reference.mpns[part.ref] ?? part.value,
		fitted: !reference.unfitted.test(part.value),
		row: []
	}));

	return {
		...board,
		runDir: paths.directory,
		output: paths.directory,
		board: paths.board,
		info: { board: reference.board, bom: '', placement: '', fabZip: '', versions: { kicad: '' } },
		byReference,
		bom: { column: () => -1, lines },
		fittedLines: lines.filter((line) => line.fitted),
		fixes: [],
		discontinued: [],
		drc,
		fab: { layersDiffering: [], layersMissing: [] },
		rp2350s: [byReference.get(reference.roles.rp2350)].filter((part) => part !== undefined),
		adcNets: new Set()
	};
}

export const evaluate = Effect.fn('evaluate')(function* (
	board: Board,
	reference: Reference,
	drc: DrcSummary
) {
	const run = referenceRun(board, reference, drc);
	const [rp2350] = run.rp2350s;
	const usbConnector = run.byReference.get(reference.roles.usb);

	if (!rp2350 || !usbConnector)
		return yield* Effect.die(
			`${reference.id} has no ${reference.roles.rp2350} or ${reference.roles.usb}`
		);

	const microSd = run.fittedLines.find((line) => line.refs === reference.roles.microSd);

	const features: Features = {
		rp2350: { status: 'found', refs: [rp2350.ref] },
		qspiFlash: absent,
		psram: absent,
		usbC: { status: 'found', refs: [usbConnector.ref] },
		wifiBle: absent,
		microSd: microSd ? { status: 'found', refs: [microSd.refs] } : absent,
		qwiic: absent,
		rgbLed: absent,
		chargerWithPowerPath: absent,
		batteryMonitoring: absent
	};

	const decoupling = checkDecoupling(run, rp2350);
	const usb = yield* checkUsb(run, rp2350, usbConnector);
	const usbNets = [...usb.dPlusNets, ...usb.dMinusNets];
	const layout = checkLayout(run, features, usbNets);
	const gates = checkGates(run, features);

	const audited = audit(board, { features, gates, layout });

	const evidence: Evidence = {
		features,
		gates,
		erc: { errors: 0 },
		drc,
		needsFixes: {
			fabNotes: [],
			bomLines: { total: 0, needingFixes: [], required: 0, missing: [] }
		},
		design: {
			decoupling,
			usb,
			battery: { dividers: [] },
			antennaKeepout: { keepouts: [] }
		},
		layout,
		fab: run.fab,
		placement: {},
		deliverables: {},
		parts: { active: 0, lines: 0 },
		boardSizeMm: { width: 0, height: 0 },
		missing3dModels: { count: 0 }
	};

	const grade = rubric(evidence, audited, undefined, board);

	const checks = grade.checks.filter((check) =>
		SCORED.some((label) => check.label.startsWith(label))
	);

	const fatal = grade.fatal.filter((check) => fatalLabels.includes(check.label));

	for (const label of SCORED) {
		if (!checks.some((check) => check.label.startsWith(label)))
			return yield* Effect.die(`Missing scored check: ${label}`);
	}

	for (const { label, status } of fatal) {
		if (label === FATAL.diodes) {
			if (
				status === 'failed' &&
				!grade.blockers.some(
					(check) =>
						check.label === CIRCUIT_LABELS.get('isolation') && check.severity === 'catastrophic'
				)
			)
				return yield* Effect.die('Reversed diode did not block supply isolation');

			continue;
		}

		const target = label === FATAL.shorts ? 'Copper isolation' : label;
		const scored = grade.checks.find((check) => check.label === target);

		if (scored?.status !== status || scored.share !== Number(status === 'passed'))
			return yield* Effect.die(`Score and qualification disagree: ${label}`);
	}

	return {
		checks: Object.fromEntries(
			checks.map(({ label, share, status, detail }) => [
				label,
				{ share: round(share, 3), status, detail }
			])
		),
		fatal: Object.fromEntries(
			fatal.map(({ label, status, detail }) => [label, { status, detail }])
		),
		measured: {
			decouplingWorstMm: Math.max(...decoupling.pins.map((pin) => pin.mm ?? Infinity)),
			usbEsd: usb.esd,
			usbNets,
			thermal: layout.thermal.pads.map(({ ref, vias, minVias }) => ({ ref, vias, minVias })),
			returnPaths: Object.fromEntries(
				busReturns(audited.returnPaths).map((bus) => [
					bus.label,
					{
						coverage: bus.mm ? round(bus.referencedMm / bus.mm, 3) : null,
						longestDetourMm: bus.longest?.mm ?? null,
						share: round(bus.share, 3)
					}
				])
			),
			routeExcessMm: round(
				audited.routes.reduce(
					(total, route) => total + Math.max(0, route.routedMm - route.allowedMm),
					0
				),
				1
			),
			routedNets: audited.routes.length,
			gates: { crystal: gates.crystal.reason, buttons: gates.buttons.reason }
		}
	};
});

export type Evaluation = Effect.Success<ReturnType<typeof evaluate>>;
