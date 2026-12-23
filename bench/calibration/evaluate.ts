import { Effect } from 'effect';
import type { Board } from '../board.ts';
import type { BomLine } from '../bom.ts';
import { round } from '../geometry.ts';
import { audit } from '../tasks/rp2350-devboard/audit.ts';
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

// Rubric checks a reference board can be held to. The rest need parts a minimal board doesn't have (charger,
// Wi-Fi module, battery), order files, or the hand review of renders.
const SCORED = [
	'DRC errors',
	'RP2350 power pins decoupled',
	'Exposed pads with enough vias',
	'USB ESD protection',
	'Direct USB, QSPI and crystal routes',
	'USB, QSPI and microSD return paths',
	'Silkscreen text',
	'USB-C, microSD, Qwiic and battery connectors',
	'USB series resistors'
];

const FATAL = [
	GATE_LABELS.get('crystal'),
	GATE_LABELS.get('buttons'),
	'Protection diodes face the right way',
	'No shorts',
	'No unconnected items'
];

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
		fixedBomLines: new Set(),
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
	const rp2350 = run.byReference.get(reference.roles.rp2350);
	const usbConnector = run.byReference.get(reference.roles.usb);

	if (!rp2350 || !usbConnector)
		return yield* Effect.die(
			`${reference.id} has no ${reference.roles.rp2350} or ${reference.roles.usb}`
		);

	const features: Features = {
		rp2350: { status: 'found', refs: [rp2350.ref] },
		qspiFlash: absent,
		psram: absent,
		usbC: { status: 'found', refs: [usbConnector.ref] },
		wifiBle: absent,
		microSd: reference.roles.microSd
			? { status: 'found', refs: [reference.roles.microSd] }
			: absent,
		qwiic: absent,
		rgbLed: absent,
		chargerWithPowerPath: absent,
		batteryMonitoring: absent
	};

	const decoupling = checkDecoupling(run, rp2350);
	const usb = yield* checkUsb(run, rp2350, usbConnector);
	const layout = checkLayout(run, features, [...usb.dPlusNets, ...usb.dMinusNets]);
	const gates = checkGates(run, features);

	const audited = audit(board, { features, gates, layout });

	const evidence: Evidence = {
		features,
		gates,
		erc: { errors: 0 },
		drc,
		needsFixes: { fabNotes: [], board: [], assembly: [], bomLines: { total: 0, needingFixes: [] } },
		design: {
			decoupling,
			usb,
			battery: { dividers: [] },
			antennaKeepout: { keepouts: [] }
		},
		layout,
		fab: { layersDiffering: [], layersMissing: [] },
		placement: {},
		deliverables: {},
		suppliers: { lines: 0, linesWithValidNumber: 0 },
		boardSizeMm: { width: 0, height: 0 },
		missing3dModels: { count: 0 }
	};

	const grade = rubric(evidence, audited, { blocked: [] });

	return {
		checks: Object.fromEntries(
			grade.checks
				.filter((check) => SCORED.some((label) => check.label.startsWith(label)))
				.map((check) => [check.label, { share: round(check.share, 3), detail: check.detail }])
		),
		fatal: Object.fromEntries(
			grade.fatal
				.filter((check) => FATAL.includes(check.label))
				.map((check) => [check.label, { status: check.status, detail: check.detail }])
		),
		measured: {
			decouplingWorstMm: Math.max(...decoupling.pins.map((pin) => pin.mm ?? Infinity)),
			usbEsd: usb.esd,
			usbNets: [...usb.dPlusNets, ...usb.dMinusNets],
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
