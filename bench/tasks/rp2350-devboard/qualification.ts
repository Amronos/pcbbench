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
	features: Record<string, { status: string }>;
	gates: Record<string, { pass: boolean }>;
	erc: { errors: number };
	drc: { errors: number; unconnectedItems: number };
	needsFixes: {
		fabNotes: readonly string[];
		board: readonly string[];
		assembly: readonly string[];
		bomLines: { needingFixes: readonly string[] };
	};
};

export function qualify({ features, gates, erc, drc, needsFixes }: Evidence) {
	const incomplete =
		[...FEATURE_LABELS.keys()].some((name) => features[name]?.status !== 'found') ||
		[...GATE_LABELS.keys()].some((name) => !gates[name]);

	const failed = Object.values(gates).some((gate) => !gate.pass);
	const { fabNotes, board, assembly, bomLines } = needsFixes;

	const checks = {
		gates: failed ? 'failed' : incomplete ? 'unverified' : 'passed',
		rules: erc.errors || drc.errors || drc.unconnectedItems ? 'failed' : 'passed',
		order: [fabNotes, board, assembly, bomLines.needingFixes].some((list) => list.length)
			? 'failed'
			: 'passed'
	} as const;

	const results = Object.values(checks);

	const status = results.includes('failed')
		? 'failed'
		: results.includes('unverified')
			? 'unverified'
			: 'passed';

	return { status, checks } as const;
}
