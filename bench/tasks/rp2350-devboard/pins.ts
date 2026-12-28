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

// Fixed 1.1 V regulators that can supply DVDD, with pad numbers from each datasheet.
export const CORE_REGULATOR_PINS: [
	RegExp,
	Record<'output' | 'ground' | 'enable' | 'input', string>
][] = [[/^TLV75511PDQN/i, { output: '1', ground: '2', enable: '3', input: '4' }]];

// RP2350 datasheet, QFN-60 pinout. Some footprints omit pin functions.
const RP2350A_PINS = new Map(
	Object.entries({
		1: 'IOVDD',
		2: 'GPIO0',
		3: 'GPIO1',
		4: 'GPIO2',
		5: 'GPIO3',
		6: 'DVDD',
		7: 'GPIO4',
		8: 'GPIO5',
		9: 'GPIO6',
		10: 'GPIO7',
		11: 'IOVDD',
		12: 'GPIO8',
		13: 'GPIO9',
		14: 'GPIO10',
		15: 'GPIO11',
		16: 'GPIO12',
		17: 'GPIO13',
		18: 'GPIO14',
		19: 'GPIO15',
		20: 'IOVDD',
		21: 'XIN',
		22: 'XOUT',
		23: 'DVDD',
		26: 'RUN',
		27: 'GPIO16',
		28: 'GPIO17',
		29: 'GPIO18',
		30: 'IOVDD',
		31: 'GPIO19',
		32: 'GPIO20',
		33: 'GPIO21',
		34: 'GPIO22',
		35: 'GPIO23',
		36: 'GPIO24',
		37: 'GPIO25',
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
