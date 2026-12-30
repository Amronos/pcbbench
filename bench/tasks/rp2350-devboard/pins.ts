import type { Footprint, Pad } from '../../board.ts';

// Raspberry Pi RM2 and Espressif ESP32-C3-WROOM-02 module pin tables.
export function radioPins({ mpn, value }: Footprint) {
	if (/^(RMC20452|SC1169|RM2\b)/i.test(mpn || value))
		return {
			family: 'RM2',
			power: ['14', '16'],
			ground: ['1', '4', '7', '11', '15', '21'],
			enables: ['12', '13'],
			bus: { CLK: '3', CS: '9', DI: '5', DO: '6' }
		} as const;

	if (/^ESP32-C3-WROOM-02/i.test(mpn || value))
		return {
			family: 'C3',
			power: ['1'],
			ground: ['9', '19'],
			enables: ['2'],
			bus: { RX: '11', TX: '12' }
		} as const;
}

export const SD_POWER = '4';
export const MEMORY_POWER = '8';
export const BATTERY_FULL_VOLTS = 4.2;

type PowerPathPins = Record<'input' | 'system' | 'battery' | 'ts' | 'ce' | 'iset', string>;

type Charger =
	| { family: 'BQ2407x'; pins: PowerPathPins & Record<'en1' | 'en2' | 'ilim', string> }
	| { family: 'BQ25185'; pins: PowerPathPins & Record<'ilimVset', string> };

// Pad numbers from each charger's datasheet; the RGT package pinout is shared across the BQ2407x family.
const CHARGERS: [RegExp, Charger][] = [
	[
		/^BQ2407[2-59]RGT/i,
		{
			family: 'BQ2407x',
			pins: {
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
		}
	],
	[
		/^BQ25185DLH/i,
		{
			family: 'BQ25185',
			pins: { system: '1', battery: '2', ce: '4', ts: '6', ilimVset: '7', iset: '8', input: '10' }
		}
	]
];

export const findCharger = (mpn: string) => CHARGERS.find(([pattern]) => pattern.test(mpn))?.[1];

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

// RP2350 datasheet, QFN-80 pinout.
const RP2350B_PINS = new Map(
	Object.entries({
		1: 'GPIO4',
		2: 'GPIO5',
		3: 'GPIO6',
		4: 'GPIO7',
		5: 'IOVDD',
		6: 'GPIO8',
		7: 'GPIO9',
		8: 'GPIO10',
		9: 'GPIO11',
		10: 'DVDD',
		11: 'GPIO12',
		12: 'GPIO13',
		13: 'GPIO14',
		14: 'GPIO15',
		15: 'IOVDD',
		16: 'GPIO16',
		17: 'GPIO17',
		18: 'GPIO18',
		19: 'GPIO19',
		20: 'GPIO20',
		21: 'GPIO21',
		22: 'GPIO22',
		23: 'GPIO23',
		24: 'IOVDD',
		25: 'GPIO24',
		26: 'GPIO25',
		27: 'GPIO26',
		28: 'GPIO27',
		29: 'IOVDD',
		30: 'XIN',
		31: 'XOUT',
		32: 'DVDD',
		33: 'SWCLK',
		34: 'SWDIO',
		35: 'RUN',
		36: 'GPIO28',
		37: 'GPIO29',
		38: 'GPIO30',
		39: 'GPIO31',
		40: 'GPIO32',
		41: 'IOVDD',
		42: 'GPIO33',
		43: 'GPIO34',
		44: 'GPIO35',
		45: 'GPIO36',
		46: 'GPIO37',
		47: 'GPIO38',
		48: 'GPIO39',
		49: 'GPIO40/ADC0',
		50: 'IOVDD',
		51: 'DVDD',
		52: 'GPIO41/ADC1',
		53: 'GPIO42/ADC2',
		54: 'GPIO43/ADC3',
		55: 'GPIO44/ADC4',
		56: 'GPIO45/ADC5',
		57: 'GPIO46/ADC6',
		58: 'GPIO47/ADC7',
		59: 'ADC_AVDD',
		60: 'IOVDD',
		61: 'VREG_AVDD',
		62: 'VREG_PGND',
		63: 'VREG_LX',
		64: 'VREG_VIN',
		65: 'VREG_FB',
		66: 'USB_DM',
		67: 'USB_DP',
		68: 'USB_OTP_VDD',
		69: 'QSPI_IOVDD',
		70: 'QSPI_SD3',
		71: 'QSPI_SCLK',
		72: 'QSPI_SD0',
		73: 'QSPI_SD2',
		74: 'QSPI_SD1',
		75: 'QSPI_SS',
		76: 'IOVDD',
		77: 'GPIO0',
		78: 'GPIO1',
		79: 'GPIO2',
		80: 'GPIO3'
	})
);

// Keep ADC aliases for battery monitoring. KiCad libraries may omit them or mark active-low pins with ~{}.
export const rp2350Pin = (rp2350: Footprint, pad: Pad) => {
	const named = pad.pinFunction
		.split('/')
		.filter((name, index) => index === 0 || /^ADC\d/.test(name))
		.join('/')
		.replace(/^([^(]*)\(.*\)$/, '$1')
		.replace(/_\d+$/, '')
		.replace(/~\{|\}/g, '')
		.replace(/^QSPI_SSn$/, 'QSPI_SS');

	const isQfn80 = rp2350.pads.some(({ number }) => number === '80');
	const datasheet = (isQfn80 ? RP2350B_PINS : RP2350A_PINS).get(pad.number) ?? '';

	return !named || datasheet.startsWith(`${named}/`) ? datasheet : named;
};
