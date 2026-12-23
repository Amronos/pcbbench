import { edgeDistances, powerPath, reversedDiodes, routes } from '../../audit.ts';
import type { Board } from '../../board.ts';
import { isGround } from '../../netlist.ts';
import { returnPaths } from '../../return-path.ts';
import { checkCircuit } from './circuit.ts';
import { CHARGER_PINS } from './pins.ts';

// Power-path chargers such as the BQ24074 let up to 1.5 A in from USB.
export const POWER_PATH_AMPS = 1.5;

type AuditContext = ReturnType<typeof auditContext>;

type Refs = { refs: readonly string[] };

type Bus = { nets: readonly string[] };

type AuditMetrics = {
	features: Record<string, Refs>;
	gates: Record<string, Refs>;
	layout: { grounding: { usb: Bus; qspi: Bus; microSd: Bus } };
};

export function auditContext({ features, gates, layout }: AuditMetrics) {
	const { usb: usbBus, qspi, microSd } = layout.grounding;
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
		busNets: [...usbBus.nets, ...qspi.nets],
		buses: { usb: usbBus.nets, qspi: qspi.nets, microSd: microSd.nets },
		circuit: {
			rp2350: features.rp2350?.refs[0],
			usbC: usb,
			charger,
			flash: features.qspiFlash?.refs ?? [],
			psram: features.psram?.refs ?? [],
			qwiic: features.qwiic?.refs ?? [],
			rgbLed: features.rgbLed?.refs ?? []
		}
	};
}

export function audit(board: Board, context: AuditContext) {
	const byRef = new Map(board.footprints.map((footprint) => [footprint.ref, footprint]));
	const charger = byRef.get(context.chargerRef ?? '');
	const pins = CHARGER_PINS.find(([pattern]) => pattern.test(charger?.mpn ?? ''))?.[1];

	const chargerPath = (path: string, pin: string | undefined, ref: string | undefined) => ({
		path,
		hottest: powerPath(
			board,
			POWER_PATH_AMPS,
			charger?.pads.filter((pad) => pad.number === pin) ?? [],
			byRef.get(ref ?? '')
		)
	});

	const crystalNets = context.crystalRefs.flatMap((ref) =>
		(byRef.get(ref)?.pads ?? []).map((pad) => pad.net)
	);

	const routeNets = [...context.busNets, ...crystalNets].filter((net) => net && !isGround(net));

	return {
		parts: board.parts.length,
		powerPaths: [
			chargerPath('battery', pins?.battery, context.batteryRef),
			chargerPath('charger output', pins?.system, context.regulatorRef)
		],
		routes: routes(board, routeNets),
		returnPaths: returnPaths(board, context.buses),
		connectors: edgeDistances(board, context.edgeRefs),
		reversedDiodes: reversedDiodes(board),
		circuit: checkCircuit(board, context.circuit)
	};
}

export type Audit = ReturnType<typeof audit>;
