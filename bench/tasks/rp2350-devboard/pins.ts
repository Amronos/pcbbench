import type { Pad } from '../../board.ts';

type ChargerPins = Record<
	'input' | 'system' | 'battery' | 'ts' | 'ce' | 'en1' | 'en2' | 'ilim' | 'iset',
	string
>;

// Pad numbers from each charger's datasheet; the RGT package pinout is shared across the BQ2407x family.
export const CHARGER_PINS: [RegExp, ChargerPins][] = [
	[
		/^BQ2407[2-59]RGT/i,
		{
			input: '13',
			system: '10',
			battery: '2',
			ts: '1',
			ce: '4',
			en2: '5',
			en1: '6',
			ilim: '12',
			iset: '16'
		}
	]
];

// RP2350A (QFN-60) pins by pad number, from the RP2350 datasheet, for footprints whose pads don't name their pin functions.
const RP2350A_PINS = new Map(
	Object.entries({
		1: 'IOVDD',
		6: 'DVDD',
		11: 'IOVDD',
		20: 'IOVDD',
		21: 'XIN',
		22: 'XOUT',
		23: 'DVDD',
		26: 'RUN',
		30: 'IOVDD',
		38: 'IOVDD',
		39: 'DVDD',
		40: 'GPIO26/ADC0',
		41: 'GPIO27/ADC1',
		42: 'GPIO28/ADC2',
		43: 'GPIO29/ADC3',
		44: 'ADC_AVDD',
		45: 'IOVDD',
		46: 'VREG_AVDD',
		47: 'VREG_PGND',
		48: 'VREG_LX',
		49: 'VREG_VIN',
		50: 'VREG_FB',
		51: 'USB_DM',
		52: 'USB_DP',
		53: 'USB_OTP_VDD',
		54: 'QSPI_IOVDD',
		55: 'QSPI_SD3',
		56: 'QSPI_SCLK',
		57: 'QSPI_SD0',
		58: 'QSPI_SD2',
		59: 'QSPI_SD1',
		60: 'QSPI_SS'
	})
);

// KiCad writes active-low pin names with an overbar, as in ~{QSPI_SS}_60 or QSPI_~{SS}_60. Some
// libraries list alternate functions or notes, as in USB_DP/UART1_TX or RUN(RESET#), or write QSPI_SSn.
// Only the ADC alternate is kept, as in GPIO26/ADC0.
export const rp2350Pin = (pad: Pad) =>
	pad.pinFunction
		.split('/')
		.filter((name, index) => index === 0 || /^ADC\d/.test(name))
		.join('/')
		.replace(/^([^(]*)\(.*\)$/, '$1')
		.replace(/_\d+$/, '')
		.replace(/~\{|\}/g, '')
		.replace(/^QSPI_SSn$/, 'QSPI_SS') ||
	RP2350A_PINS.get(pad.number) ||
	'';
