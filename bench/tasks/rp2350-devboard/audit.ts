import { edgeDistances, powerPath, reversedDiodes, routes } from '../../audit.ts';
import type { Board } from '../../board.ts';
import { distance } from '../../geometry.ts';
import { isGround, isTwoTerminal, terminals } from '../../netlist.ts';
import { returnPaths } from '../../return-path.ts';
import { checkCircuit } from './circuit.ts';
import { findCharger, MEMORY_POWER, radioPins, SD_POWER } from './pins.ts';

// Power-path chargers such as the BQ24074 let up to 1.5 A in from USB.
export const POWER_PATH_AMPS = 1.5;

type Refs = { refs: readonly string[] };

type Bus = { nets: readonly string[] };

type AuditMetrics = {
	features: Record<string, Refs>;
	gates: Record<string, Refs>;
	layout: { grounding: { usb: Bus; qspi: Bus; microSd: Bus } };
};

function auditContext({ features, gates, layout }: AuditMetrics) {
	const { usb: usbBus, qspi, microSd } = layout.grounding;
	const usb = features.usbC?.refs[0];
	const charger = features.chargerWithPowerPath?.refs[0];
	const microSdRef = features.microSd?.refs[0];
	const powerRefs = gates.powerPath?.refs ?? [];
	const battery = powerRefs.find((ref) => /^J\d/.test(ref) && ref !== usb);

	return {
		batteryRef: battery,
		regulatorRef: powerRefs.find((ref) => /^U\d/.test(ref) && ref !== charger),
		edgeRefs: [usb, microSdRef, features.qwiic?.refs[0], battery].filter(
			(ref) => ref !== undefined
		),
		crystalRefs: gates.crystal?.refs ?? [],
		buses: { usb: usbBus.nets, qspi: qspi.nets, microSd: microSd.nets },
		circuit: {
			rp2350: features.rp2350?.refs[0],
			usbC: usb,
			charger,
			microSd: microSdRef,
			wifiBle: features.wifiBle?.refs[0],
			batteryMonitoring: features.batteryMonitoring?.refs ?? [],
			flash: features.qspiFlash?.refs ?? [],
			psram: features.psram?.refs ?? [],
			qwiic: features.qwiic?.refs ?? [],
			rgbLed: features.rgbLed?.refs ?? []
		}
	};
}

export function audit(board: Board, metrics: AuditMetrics) {
	const context = auditContext(metrics);
	const byRef = new Map(board.footprints.map((footprint) => [footprint.ref, footprint]));
	const charger = byRef.get(context.circuit.charger ?? '');
	const pins = findCharger(charger?.mpn ?? '')?.pins;
	const { flash, psram, microSd, wifiBle } = context.circuit;
	const radio = byRef.get(wifiBle ?? '');

	const capacitorPads = board.parts
		.filter((part) => isTwoTerminal(part, 'C') && terminals(part).some((pad) => isGround(pad.net)))
		.flatMap(terminals)
		.filter((pad) => pad.net && !isGround(pad.net));

	const bypassByRail = Map.groupBy(capacitorPads, (pad) => pad.net);

	// Measure to the rail pad, not the ground end of a nearby capacitor on a different rail.
	const bypass = (ref: string | undefined, numbers: readonly string[]) => {
		const part = byRef.get(ref ?? '');

		return numbers.map((number) => {
			const pin = part?.pads.find((pad) => pad.number === number);
			const pads = pin && bypassByRail.get(pin.net);
			const mm = pin && pads ? Math.min(...pads.map((pad) => distance(pad, pin))) : null;

			return { pin: `${ref ?? '?'}.${number}`, mm };
		});
	};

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

	const routeNets = [...context.buses.usb, ...context.buses.qspi, ...crystalNets].filter(
		(net) => net && !isGround(net)
	);

	return {
		parts: board.parts.length,
		bypass: [
			...bypass(flash[0], [MEMORY_POWER]),
			...bypass(psram[0], [MEMORY_POWER]),
			...bypass(microSd, [SD_POWER]),
			...bypass(wifiBle, (radio && radioPins(radio)?.power) ?? ['?'])
		],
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
