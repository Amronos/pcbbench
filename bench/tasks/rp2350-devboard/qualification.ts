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

export function qualify(
	{ features, gates, erc, drc, needsFixes }: Evidence,
	findings: ReadonlyArray<{ severity: 'minor' | 'major' | 'fatal' }> | undefined
) {
	const incomplete =
		[...FEATURE_LABELS.keys()].some((name) => features[name]?.status !== 'found') ||
		[...GATE_LABELS.keys()].some((name) => !gates[name]);

	const failed = Object.values(gates).some((gate) => !gate.pass);
	const { fabNotes, board, assembly, bomLines } = needsFixes;
	const major = findings?.filter((item) => item.severity === 'major').length ?? 0;
	const fatal = findings?.filter((item) => item.severity === 'fatal').length ?? 0;

	const checks = {
		gates: failed ? 'fail' : incomplete ? 'unknown' : 'pass',
		rules: erc.errors || drc.errors || drc.unconnectedItems ? 'fail' : 'pass',
		order: [fabNotes, board, assembly, bomLines.needingFixes].some((list) => list.length)
			? 'fail'
			: 'pass',
		review: !findings ? 'unknown' : fatal || major ? 'fail' : 'pass'
	} as const;

	const results = Object.values(checks);

	const status = results.includes('fail')
		? 'blocked'
		: results.includes('unknown')
			? 'unknown'
			: 'pass';

	return { status, checks, fatal, major } as const;
}
