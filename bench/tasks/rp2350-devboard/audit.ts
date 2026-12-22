import { edgeDistances, powerPath, reversedDiodes, routes } from '../../audit.ts';
import type { Board } from '../../board.ts';
import { CHARGER_PINS } from '../../gates.ts';
import { isGround } from '../../netlist.ts';

// The judge prompt takes the charger output and battery path at 1.5 A.
export const POWER_PATH_AMPS = 1.5;

// Card detect is a static signal, so its route length doesn't matter.
const CARD_DETECT = /DET|_CD$/i;

type AuditContext = ReturnType<typeof auditContext>;

type Refs = { refs: readonly string[] };

type AuditMetrics = {
	features: Record<string, Refs>;
	gates: Record<string, Refs>;
	layout: { grounding: Record<'usb' | 'qspi' | 'microSd', { nets: readonly string[] }> };
};

export function auditContext({ features, gates, layout }: AuditMetrics) {
	const usb = features.usbC?.refs[0];
	const charger = features.chargerWithPowerPath?.refs[0];
	const powerPath = gates.powerPath?.refs ?? [];
	const battery = powerPath.find((ref) => /^J\d/.test(ref) && ref !== usb);

	return {
		chargerRef: charger,
		batteryRef: battery,
		regulatorRef: powerPath.find((ref) => /^U\d/.test(ref) && ref !== charger),
		edgeRefs: [usb, features.microSd?.refs[0], features.qwiic?.refs[0], battery].filter(
			(ref) => ref !== undefined
		),
		crystalRefs: gates.crystal?.refs ?? [],
		busNets: [layout.grounding.usb.nets, layout.grounding.qspi.nets, layout.grounding.microSd.nets]
	};
}

export function audit(board: Board, context: AuditContext) {
	const byRef = new Map(board.footprints.map((footprint) => [footprint.ref, footprint]));
	const charger = byRef.get(context.chargerRef ?? '');
	const pins = CHARGER_PINS.find(([pattern]) => pattern.test(charger?.mpn ?? ''))?.[1];

	const chargerPath = (path: string, pin: string | undefined, ref: string | undefined) => {
		const from = charger?.pads.filter((pad) => pad.number === pin) ?? [];

		return {
			path,
			net: from[0]?.net ?? '',
			to: ref,
			hottest: powerPath(board, POWER_PATH_AMPS, from, byRef.get(ref ?? ''))
		};
	};

	const crystalNets = context.crystalRefs.flatMap((ref) =>
		(byRef.get(ref)?.pads ?? []).map((pad) => pad.net)
	);

	const routeNets = [...context.busNets.flat(), ...crystalNets].filter(
		(net) => net && !isGround(net) && !CARD_DETECT.test(net)
	);

	return {
		parts: board.parts.length,
		powerPaths: [
			chargerPath('battery', pins?.battery, context.batteryRef),
			chargerPath('charger output', pins?.system, context.regulatorRef)
		],
		routes: routes(board, routeNets),
		connectors: edgeDistances(board, context.edgeRefs),
		reversedDiodes: reversedDiodes(board)
	};
}

export type Audit = ReturnType<typeof audit>;
