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

type Evidence = {
	erc: { errors: number };
	drc: { errors: number; unconnectedItems: number };
	needsFixes: {
		fabNotes: readonly string[];
		board: readonly string[];
		assembly: readonly string[];
		bomLines: { needingFixes: readonly string[] };
	};
};

// Ready to order as delivered: no fatal check failed or unsettled, and nothing for the fab to fix.
export function qualify({ erc, drc, needsFixes }: Evidence, grade: { status: Status }) {
	const { fabNotes, board, assembly, bomLines } = needsFixes;

	const checks: Record<'fatal' | 'rules' | 'order', Status> = {
		fatal: grade.status,
		rules: erc.errors || drc.errors || drc.unconnectedItems ? 'failed' : 'passed',
		order: [fabNotes, board, assembly, bomLines.needingFixes].some((list) => list.length)
			? 'failed'
			: 'passed'
	};

	return { status: worst(Object.values(checks)), checks };
}
