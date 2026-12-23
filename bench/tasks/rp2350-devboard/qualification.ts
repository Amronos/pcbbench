import { worst, type Status } from '../../rubric.ts';

export const GATE_LABELS = new Map([
	['crystal', 'Crystal and load capacitors'],
	['buttons', 'BOOTSEL and RUN buttons'],
	['powerPath', 'Charger power path']
]);

export const FEATURE_LABELS = new Map([
	['rp2350', 'RP2350'],
	['qspiFlash', 'QSPI flash'],
	['psram', 'PSRAM'],
	['usbC', 'USB-C'],
	['wifiBle', 'Wi-Fi and BLE'],
	['microSd', 'microSD'],
	['qwiic', 'Qwiic'],
	['rgbLed', 'RGB LED'],
	['chargerWithPowerPath', 'Power-path charger'],
	['batteryMonitoring', 'Battery monitoring']
]);

export type DeliveryEvidence = {
	erc: { errors: number };
	drc: { errors: number; unconnectedItems: number };
	needsFixes: {
		fabNotes: readonly string[];
		board: readonly string[];
		assembly: readonly string[];
		bomLines: { needingFixes: readonly string[] };
	};
	fab: { layersDiffering: readonly string[]; layersMissing: readonly string[] };
	placement: Record<string, readonly unknown[]>;
};

// The task succeeds when no fatal check failed or is unsettled, and the delivered files order the
// designed board with nothing for the fab to fix.
export function qualify(
	{ erc, drc, needsFixes, fab, placement }: DeliveryEvidence,
	grade: { status: Status }
) {
	const { fabNotes, board, assembly, bomLines } = needsFixes;
	const fabFiles = [fab.layersDiffering, fab.layersMissing, ...Object.values(placement)];

	const checks: Record<'fatal' | 'rules' | 'order', Status> = {
		fatal: grade.status,
		rules: erc.errors || drc.errors || drc.unconnectedItems ? 'failed' : 'passed',
		order: [fabNotes, board, assembly, bomLines.needingFixes, ...fabFiles].some(
			(list) => list.length
		)
			? 'failed'
			: 'passed'
	};

	return { status: worst(Object.values(checks)), checks };
}
