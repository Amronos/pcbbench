import type { Board, Footprint } from '../../board.ts';
import {
	acrossEsd,
	isGround,
	isPower,
	onNet,
	otherNet,
	readOhms,
	supplyNets,
	terminals
} from '../../netlist.ts';
import { severity, worst as worstStatus, type Severity, type Status } from '../../rubric.ts';
import { battery } from './battery.ts';
import { regulator } from './regulator.ts';
import {
	BATTERY_FULL_VOLTS,
	CORE_REGULATOR_PINS,
	findCharger,
	MEMORY_POWER,
	radioPins,
	rp2350Pin,
	SD_POWER
} from './pins.ts';

// A confirmed miswiring fails; a design the audit can't follow, such as a PD controller on CC, is unverified.
export type Finding = { status: Status; detail: string; impact?: Severity };

const pass = (detail: string): Finding => ({ status: 'passed', detail });
const fail = (detail: string): Finding => ({ status: 'failed', detail });
const unverified = (detail: string): Finding => ({ status: 'unverified', detail });

const worst = (findings: Finding[]): Finding => ({
	status: worstStatus(findings.map((finding) => finding.status)),
	detail: findings
		.toSorted((a, b) => severity(b.status) - severity(a.status))
		.map((finding) => finding.detail)
		.join('; ')
});

export const CIRCUIT_LABELS = new Map([
	['usbPower', 'USB-C VBUS and GND'],
	['usbCc', 'USB-C CC pull-downs'],
	['usbData', 'USB-C data lines'],
	['supplies', 'RP2350 supply pins'],
	['isolation', 'Supply isolation and RP2350 ground'],
	['boot', 'Reset release and boot-bus bias'],
	['battery', 'Cell contacts and USB/battery paths to SYS'],
	['regulator', 'System regulator startup and output'],
	['coreRegulator', 'RP2350 core regulator'],
	['flash', 'QSPI flash wiring'],
	['psram', 'PSRAM wiring'],
	['charger', 'Charger configuration'],
	['microSd', 'microSD supply and host bus'],
	['wifiBle', 'Wi-Fi and BLE supply, enables and host bus'],
	['batteryMonitoring', 'Battery voltage at the RP2350 ADC'],
	['qwiic', 'Qwiic connector'],
	['rgbLed', 'RGB LED data and supply']
]);

type OhmRange = readonly [min: number, max: number];

// USB Type-C Rd is 5.1 kΩ ±20%, or ±10% for a sink that reads the source's current advertisement.
const RD_OHMS: OhmRange = [4080, 6120];

// QMI chip select 1 (function F9) is only on these GPIOs; GPIO47 is RP2350B only.
const QMI_CS1_GPIOS = [0, 8, 19, 47];

// Every 8-pin SPI/QSPI flash and PSRAM the feature list accepts shares this SOIC-8/WSON-8/USON-8 pinout.
const MEMORY_PADS = {
	cs: '1',
	io1: '2',
	io2: '3',
	gnd: '4',
	io0: '5',
	clk: '6',
	io3: '7',
	vcc: MEMORY_POWER
};

const QSPI_LINES = [
	['clk', 'QSPI_SCLK'],
	['io0', 'QSPI_SD0'],
	['io1', 'QSPI_SD1'],
	['io2', 'QSPI_SD2'],
	['io3', 'QSPI_SD3']
] as const;

// Board-side header numbering, as Adafruit and SparkFun boards use it.
const QWIIC_PADS = { gnd: '1', vcc: '2', sda: '3', scl: '4' };

const LED_FUNCTIONS = {
	dataOut: /^DO(UT)?$/i,
	vss: /^(VSS|GND)$/i,
	dataIn: /^DIN?$/i,
	vdd: /^(VDD|VCC)$/i
};

type LedRole = keyof typeof LED_FUNCTIONS;

// Pad numbers from each LED's datasheet, for footprints whose pads don't name their pin functions.
const LED_PADS: [RegExp, Record<LedRole, string>][] = [
	[/^WS2812B-2020/i, { dataOut: '1', vss: '2', dataIn: '3', vdd: '4' }],
	[/^WS2812B(?!-2020)/i, { vdd: '1', dataOut: '2', vss: '3', dataIn: '4' }]
];

const RP2350_SUPPLIES = ['IOVDD', 'QSPI_IOVDD', 'USB_OTP_VDD', 'ADC_AVDD', 'VREG_VIN', 'VREG_AVDD'];

// BQ2407x programming constants and valid resistor ranges, from its datasheet's electrical characteristics.
const BQ2407X = {
	kIset: 890,
	isetOhms: [590, 8900]
} satisfies Record<string, number | OhmRange>;

const BQ25185 = { kIset: 300, isetOhms: [300, 30_000] } satisfies Record<string, number | OhmRange>;

// BQ25185 ILIM/VSET resistors that set the 4.2 V single-cell Li-ion regulation voltage, with their input limits.
const BQ25185_4V2_ILIM = new Map([
	[24_000, 100],
	[18_000, 500],
	[13_000, 1100]
]);

const NTC = /^(R|TH|RT|NTC)\d/;

export type CircuitRefs = {
	rp2350?: string;
	usbC?: string;
	charger?: string;
	microSd?: string;
	wifiBle?: string;
	batteryMonitoring?: readonly string[];
	flash: readonly string[];
	psram: readonly string[];
	qwiic: readonly string[];
	rgbLed: readonly string[];
};

export function checkCircuit(board: Board, refs: CircuitRefs) {
	const footprints = board.footprints.filter((part) => part.isPart);
	const byRef = new Map(footprints.map((footprint) => [footprint.ref, footprint]));
	const rp2350 = byRef.get(refs.rp2350 ?? '');
	const charger = byRef.get(refs.charger ?? '');
	const config = charger && findCharger(charger.mpn);
	const padsByNet = Map.groupBy(footprints.flatMap(terminals), (pad) => pad.net);

	const connected = (net: string) =>
		!!net && !net.startsWith('unconnected-') && (padsByNet.get(net)?.length ?? 0) >= 2;

	const inSeries = footprints.filter(
		(footprint) =>
			footprint.isPart && /^(R|FB)\d/.test(footprint.ref) && terminals(footprint).length === 2
	);

	// The net and the far side of any series resistor or ferrite on it.
	const reach = (net: string) =>
		new Set([
			net,
			...inSeries
				.filter((part) => onNet(part, net))
				.map((part) => otherNet(part, net))
				.filter((other) => other && !isPower(footprints, other))
		]);

	const chipsOn = (nets: Set<string>, except: ReadonlyArray<Footprint | undefined>) =>
		footprints
			.filter(
				(footprint) =>
					/^U\d/.test(footprint.ref) &&
					!except.includes(footprint) &&
					footprint.pads.some((pad) => nets.has(pad.net))
			)
			.map((footprint) => footprint.ref);

	const resistorsTo = (net: string, far: (other: string) => boolean, refs = /^R\d/) =>
		footprints.filter(
			(part) =>
				part.isPart &&
				refs.test(part.ref) &&
				terminals(part).length === 2 &&
				onNet(part, net) &&
				far(otherNet(part, net))
		);

	const resistorsToGround = (net: string, refs?: RegExp) => resistorsTo(net, isGround, refs);

	const inRange = (ohms: number | undefined, [min, max]: OhmRange) =>
		ohms !== undefined && ohms >= min && ohms <= max;

	const padNet = (footprint: Footprint, number: string) =>
		terminals(footprint).find((pad) => pad.number === number)?.net ?? '';

	const rpPins = rp2350
		? terminals(rp2350).map((pad) => ({ ...pad, pin: rp2350Pin(rp2350, pad) }))
		: [];

	const rpPads = (pin: string) => rpPins.filter((pad) => pad.pin === pin);

	const rpNet = (pin: string) => rpPads(pin)[0]?.net ?? '';

	const gpios = rpPins.flatMap((pad) => {
		const number = pad.pin.match(/^GPIO(\d+)/)?.[1];

		return number === undefined ? [] : [{ ...pad, gpio: Number(number) }];
	});

	const findGpio = (nets: Set<string>) => gpios.find((pad) => nets.has(pad.net));

	const gpioOn = (net: string) => {
		if (!connected(net) || isGround(net) || ioSupply.has(net) || coreNets.has(net)) return;
		const nets = new Set([net]);

		for (const link of resistorsTo(net, (other) => !isPower(footprints, other)))
			if (inRange(readOhms(link.value), [0, 1000])) nets.add(otherNet(link, net));

		return findGpio(nets)?.gpio;
	};

	const coreNets = new Set(rpPads('DVDD').map((pad) => pad.net));
	const io = rpNet('IOVDD');

	const ioSupply = supplyNets(
		footprints.filter((part) => /^(FB|F)\d/.test(part.ref)),
		[io]
	);

	const connector = byRef.get(refs.usbC ?? '');

	const usbNets = (id: string) =>
		(connector ? terminals(connector) : [])
			.filter((pad) => pad.number.match(/[AB]\d+/g)?.includes(id))
			.map((pad) => pad.net);

	function checkUsbPower(): Finding {
		const vbusPads = ['A4', 'A9', 'B4', 'B9'].flatMap(usbNets);
		const vbus = new Set(vbusPads);
		const ground = ['A1', 'A12', 'B1', 'B12'].flatMap(usbNets);

		if (vbusPads.some(isGround)) return fail('USB-C VBUS tied to ground');

		if (ground.some((net) => !isGround(net) || !connected(net)))
			return fail(`GND pads on ${[...new Set(ground)].join(', ')}`);

		if (vbusPads.some((net) => !connected(net))) return fail('USB-C VBUS pad unconnected');

		if (vbusPads.length < 4 || ground.length < 4)
			return unverified(`missing USB-C VBUS or GND pad numbers on ${refs.usbC ?? 'connector'}`);

		if (vbus.size > 1) return unverified(`VBUS pads split across ${[...vbus].join(', ')}`);

		return pass(`VBUS pads on ${vbusPads[0]}; GND pads on ground`);
	}

	function checkCc(pin: string, net: string): Finding {
		if (!connected(net)) return fail(`${pin} floats, so USB-C chargers leave VBUS off`);
		const chips = chipsOn(new Set([net]), [connector]);

		if (chips.length) return unverified(`${pin} goes to ${chips.join(', ')}`);
		const pullDowns = resistorsToGround(net);
		const ohms = pullDowns.map((part) => readOhms(part.value));
		const named = pullDowns.map((part) => `${part.ref} ${part.value}`).join(', ');

		if (resistorsTo(net, (other) => !isGround(other)).length)
			return unverified(`${pin} has additional bias or series components`);

		if (ohms.includes(undefined)) return unverified(`${pin} → ${named} → GND, value unreadable`);
		const equivalent = 1 / ohms.reduce<number>((sum, value) => sum + 1 / value!, 0);

		if (inRange(equivalent, RD_OHMS)) return pass(`${pin} → ${named} → GND`);

		return fail(
			pullDowns.length
				? `${pin} → ${named} → GND, but Rd must be 5.1 kΩ ±20%`
				: `${pin} (${net}) has no 5.1 kΩ pull-down to GND`
		);
	}

	function checkUsbCc(): Finding {
		if (!usbNets('A5').length || !usbNets('B5').length)
			return unverified('Cannot identify both CC pads by number');
		const [cc1 = '', cc2 = ''] = ['A5', 'B5'].map((id) => usbNets(id)[0]);

		if (cc1 === cc2 && connected(cc1))
			return fail(
				`CC1 and CC2 share ${cc1}; each needs its own Rd, or chargers with e-marked cables leave VBUS off`
			);

		return worst([checkCc('CC1', cc1), checkCc('CC2', cc2)]);
	}

	function checkUsbData(): Finding {
		const plus = new Set(['A6', 'B6'].flatMap(usbNets));
		const minus = new Set(['A7', 'B7'].flatMap(usbNets));
		const [dPlus = '', dMinus = ''] = [[...plus][0], [...minus][0]];

		if (['A6', 'B6', 'A7', 'B7'].some((id) => !usbNets(id).length))
			return unverified('Cannot identify USB data contacts for both orientations');

		if (dPlus === dMinus && dPlus) return fail(`D+ and D− share ${dPlus}`);

		if (plus.size !== 1 || minus.size !== 1 || !connected(dPlus) || !connected(dMinus))
			return fail(
				`D+ pads on ${[...plus].join(', ') || 'nothing'} and D− pads on ${[...minus].join(', ') || 'nothing'}; ` +
					'A6 must join B6 and A7 must join B7 for both plug orientations'
			);

		const [mcuPlus, mcuMinus] = [rpNet('USB_DP'), rpNet('USB_DM')];

		if (mcuPlus && mcuPlus === mcuMinus) return fail(`USB_DP and USB_DM share ${mcuPlus}`);

		const reaches = (mcu: string, net: string) => {
			if (!connected(mcu)) return false;

			const nets = reach(mcu);

			return nets.has(net) || acrossEsd(footprints, net).some((side) => nets.has(side));
		};

		if (reaches(mcuPlus, dPlus) && reaches(mcuMinus, dMinus)) {
			for (const [mcu, socket] of [
				[mcuPlus, dPlus],
				[mcuMinus, dMinus]
			] as const) {
				const sides = new Set([socket, ...acrossEsd(footprints, socket)]);

				if (sides.has(mcu)) continue;

				const [link, extra] = resistorsTo(mcu, (net) => sides.has(net));

				if (!link || extra) return unverified(`Check series network on ${mcu}`);

				const ohms = readOhms(link.value);

				if (ohms === undefined) return unverified(`${link.ref} series value unknown`);

				if (ohms >= 1000)
					return fail(
						`${link.ref} ${link.value} in series with ${mcu} prevents full-speed signaling`
					);

				if (ohms > 47) return unverified(`${link.ref} ${link.value}: check full-speed termination`);
			}

			return pass(`connector D+ (${dPlus}) reaches USB_DP and D− (${dMinus}) reaches USB_DM`);
		}

		if (reaches(mcuPlus, dMinus) && reaches(mcuMinus, dPlus))
			return fail(`connector D+ (${dPlus}) reaches USB_DM and D− (${dMinus}) reaches USB_DP`);

		const between = chipsOn(reach(dPlus), [rp2350, connector]).filter((ref) =>
			chipsOn(reach(mcuPlus), [rp2350]).includes(ref)
		);

		return between.length
			? unverified(`USB data passes through ${between.join(', ')}`)
			: fail(
					`D+ (${dPlus}) and D− (${dMinus}) don't reach USB_DP (${mcuPlus}) and USB_DM (${mcuMinus})`
				);
	}

	// Compare physical nets, not supplyNets: a protection FET or diode is not a short.
	function checkIsolation(): Finding {
		const pins = config?.pins;
		const rails = new Map<string, string>();

		const groups = {
			VBUS: [
				...['A4', 'A9', 'B4', 'B9'].flatMap(usbNets),
				...(charger && pins ? [padNet(charger, pins.input)] : [])
			],
			BAT: charger && pins ? [padNet(charger, pins.battery)] : [],
			SYS: charger && pins ? [padNet(charger, pins.system)] : [],
			IO: RP2350_SUPPLIES.flatMap((pin) => rpPads(pin).map((pad) => pad.net)),
			DVDD: [...coreNets]
		};

		for (const [role, nets] of Object.entries(groups)) {
			for (const net of nets) {
				if (!net || net.startsWith('unconnected-')) continue;

				if (isGround(net)) return fail(`${role} tied to ${net}`);

				const other = rails.get(net);

				if (other && other !== role) {
					const joined = fail(`${role} and ${other} directly joined on ${net}`);

					return role === 'SYS' ? { ...joined, impact: 'major' } : joined;
				}

				rails.set(net, role);
			}
		}

		const number = rpPins.some((pad) => pad.number === '80') ? '81' : '61';
		const ep = rpPins.filter((pad) => pad.number === number);
		const short = ep.find((pad) => rails.has(pad.net));

		if (short) return fail(`RP2350 exposed ground pad tied to ${short.net}`);

		if (!ep.length || ep.some((pad) => !isGround(pad.net)) || new Set(rails.values()).size !== 5)
			return unverified('Cannot establish all five rails and exposed ground pad');

		return pass(`Separate VBUS, BAT, SYS, I/O and core; ${rp2350?.ref}.${number} grounded`);
	}

	function checkBoot(): Finding {
		const run = rpNet('RUN');
		const ss = rpNet('QSPI_SS');

		if (!rpPads('RUN').length || !rpPads('QSPI_SS').length)
			return unverified('Unknown RUN or QSPI_SS pin');

		if (run && run === ss) return fail(`Asserting flash CS also resets the MCU on ${run}`);

		// RUN and QSPI_SS have internal pull-ups. A missing external resistor alone is not a fault.
		for (const [pin, net] of [
			['RUN', run],
			['QSPI_SS', ss]
		] as const) {
			if (!net || net.startsWith('unconnected-')) continue;

			if (isGround(net)) return fail(`${pin} held low on ${net}`);

			const down = resistorsToGround(net);

			if (down.some((part) => readOhms(part.value) === 0))
				return fail(`${pin} strapped low through 0 Ω`);

			if (down.length)
				return unverified(`Check ${pin} reset bias via ${down.map((part) => part.ref).join(', ')}`);
		}

		const lines = [ss, ...QSPI_LINES.map(([, pin]) => rpNet(pin))];

		if (lines.some((net) => !net)) return unverified('Incomplete RP2350 bus pin map');

		if (
			new Set(lines).size !== lines.length ||
			lines.some((net) => isGround(net) || ioSupply.has(net) || coreNets.has(net) || net === run)
		)
			return fail(`Flash bus aliases reset, a rail or another bus line: ${lines.join(', ')}`);

		for (const ref of refs.psram) {
			const part = byRef.get(ref);
			const pins = part && memoryPads(part);

			if (!pins) return unverified(`Unknown ${ref} select pin`);

			if (!QSPI_LINES.some(([role, pin]) => reach(pins(role)).has(rpNet(pin)))) continue;

			const cs = pins('cs');

			if (lines.includes(cs) || isGround(cs))
				return fail(`${ref} CS on ${cs} cannot stay deselected during flash boot`);

			const pulls = resistorsTo(cs, (net) => ioSupply.has(net));

			if (
				!pulls.some((part) => inRange(readOhms(part.value), [1000, 22000])) ||
				resistorsToGround(cs).length
			)
				return unverified(`Check ${ref} CS bias on ${cs} before GPIO initialization`);
		}

		return pass(`RUN released; ${ss} independent of clock, data and shared-bus PSRAM select`);
	}

	function checkSupplies(): Finding {
		const findings = [...RP2350_SUPPLIES, 'DVDD', 'VREG_PGND'].flatMap((pin) => {
			const pads = rpPads(pin);
			const ground = pin === 'VREG_PGND';

			if (!pads.length) return [unverified(`no ${pin} pad found`)];

			return pads
				.filter((pad) => (ground ? !isGround(pad.net) : !connected(pad.net) || isGround(pad.net)))
				.map((pad) => fail(`${pin} pad ${pad.number} is on ${pad.net || 'no net'}`));
		});

		for (const pin of RP2350_SUPPLIES) {
			for (const { net } of rpPads(pin)) {
				if (coreNets.has(net)) findings.push(fail(`${pin} shares DVDD`));
				else if (ioSupply.has(net)) continue;
				else if (!(
					['ADC_AVDD', 'VREG_AVDD'].includes(pin) &&
					resistorsTo(net, (rail) => ioSupply.has(rail)).some((r) =>
						inRange(readOhms(r.value), [0, 100])
					)
				))
					findings.push(unverified(`Cannot trace ${pin} (${net}) to ${io}`));
			}
		}

		if (coreNets.size > 1)
			findings.push(unverified(`DVDD pads split across ${[...coreNets].join(', ')}`));

		return findings.length
			? worst(findings)
			: pass('every supply pin connected, DVDD on its own net');
	}

	// The RP2350 datasheet's external core supply leaves VREG_LX open and grounds VREG_FB.
	function checkExternalCore(core: string, fb: string): Finding {
		const suppliers = chipsOn(coreNets, [rp2350]);
		const [ref] = suppliers;

		if (!ref) return unverified('VREG_LX floats and no U part supplies DVDD');

		const regulator = byRef.get(ref)!;
		const pins = CORE_REGULATOR_PINS.find(([pattern]) => pattern.test(regulator.mpn))?.[1];

		if (suppliers.length > 1 || !pins)
			return unverified(`external core supply: DVDD (${core}) from ${suppliers.join(', ')}`);

		const wired =
			padNet(regulator, pins.output) === core &&
			isGround(padNet(regulator, pins.ground)) &&
			[pins.input, pins.enable].every((pin) => ioSupply.has(padNet(regulator, pin)));

		return worst([
			wired
				? pass(`${regulator.ref} ${regulator.mpn} supplies DVDD (${core}) with 1.1 V`)
				: unverified(`can't follow how ${regulator.ref} ${regulator.mpn} supplies DVDD (${core})`),
			isGround(fb)
				? pass('VREG_FB grounded')
				: fail(`VREG_FB on ${fb || 'no net'}, not ground, with an external core supply`)
		]);
	}

	function checkCoreRegulator(): Finding {
		if (coreNets.size !== 1 || !rpPads('VREG_FB').length)
			return unverified('Cannot identify a single DVDD net and feedback pin');
		const [lx, fb] = [rpNet('VREG_LX'), rpNet('VREG_FB')];
		const [core = ''] = coreNets;

		if (!connected(lx)) return checkExternalCore(core, fb);

		const inductor = footprints.find(
			(footprint) =>
				/^L\d/.test(footprint.ref) && terminals(footprint).length === 2 && onNet(footprint, lx)
		);

		if (!inductor) return unverified(`no L inductor on VREG_LX (${lx})`);

		const output = otherNet(inductor, lx);

		return worst([
			output === core
				? pass(`VREG_LX → ${inductor.ref} → DVDD (${core})`)
				: fail(`${inductor.ref} takes VREG_LX to ${output}, not DVDD (${core})`),
			fb === core
				? pass('VREG_FB on DVDD')
				: fail(`VREG_FB on ${fb || 'no net'}, not DVDD (${core})`)
		]);
	}

	const memoryPads = (memory: Footprint) => {
		const numbers = new Set(terminals(memory).map((pad) => pad.number));

		return Object.values(MEMORY_PADS).every((number) => numbers.has(number)) &&
			[...numbers].every((number) => /^[1-9]$/.test(number))
			? (role: keyof typeof MEMORY_PADS) => padNet(memory, MEMORY_PADS[role])
			: undefined;
	};

	function checkMemoryPower(net: (role: keyof typeof MEMORY_PADS) => string) {
		const [vcc, gnd, qspiVdd] = [net('vcc'), net('gnd'), rpNet('QSPI_IOVDD')];

		return [
			isGround(gnd) ? pass('GND grounded') : fail(`GND (pad 4) on ${gnd || 'no net'}`),
			!connected(vcc) || isGround(vcc)
				? fail(`VCC (pad 8) on ${vcc || 'no net'}`)
				: vcc === qspiVdd || (ioSupply.has(qspiVdd) && ioSupply.has(vcc))
					? pass(`VCC on QSPI_IOVDD (${vcc})`)
					: unverified(`VCC on ${vcc}, QSPI_IOVDD on ${qspiVdd}; check they match`)
		];
	}

	function checkMemory(ref: string, kind: 'flash' | 'psram'): Finding {
		const memory = byRef.get(ref);
		const net = memory && memoryPads(memory);

		if (!memory || !net) return unverified(`${ref} pinout unknown`);

		const wrong = QSPI_LINES.filter(
			([role, pin]) => !connected(net(role)) || !reach(net(role)).has(rpNet(pin))
		);

		for (const [role, pin] of [...QSPI_LINES, ['cs', 'QSPI_SS'] as const]) {
			if (role === 'cs' && kind !== 'flash') continue;
			const line = net(role);

			if (line === rpNet(pin) || !reach(line).has(rpNet(pin))) continue;
			const [link, extra] = resistorsTo(line, (other) => other === rpNet(pin));

			if (!link || extra || !inRange(readOhms(link.value), [0, 100]))
				return unverified(`Check ${ref} ${role} series network on ${line}`);
		}

		const lines =
			wrong.length === QSPI_LINES.length && kind === 'psram'
				? unverified(`${ref} isn't on the QSPI bus, so it needs a PIO driver`)
				: wrong.length
					? fail(
							wrong
								.map(
									([role, pin]) => `${role.toUpperCase()} on ${net(role) || 'no net'}, not ${pin}`
								)
								.join(', ')
						)
					: pass(`${ref} clock and data on the QSPI bus`);

		const cs = net('cs');

		const select = () => {
			if (kind === 'flash')
				return connected(cs) && reach(cs).has(rpNet('QSPI_SS'))
					? pass('CS on QSPI_SS')
					: fail(`CS on ${cs || 'no net'}, not QSPI_SS (${rpNet('QSPI_SS')})`);

			if (lines.status === 'unverified') return lines;
			const gpio = gpioOn(cs);

			if (gpio === undefined) return fail(`CS (${cs || 'no net'}) reaches no GPIO`);

			if (!QMI_CS1_GPIOS.includes(gpio))
				return unverified(`CS on GPIO${gpio}; check software select, not a native QMI CS1 pin`);

			return resistorsTo(cs, (other) => ioSupply.has(other)).length
				? pass(`CS on GPIO${gpio} (QMI CS1), pulled up`)
				: unverified(`CS on GPIO${gpio} (QMI CS1) has no pull-up, so it may power up selected`);
		};

		return worst([lines, select(), ...checkMemoryPower(net)]);
	}

	const checkMemories = (refList: readonly string[], kind: 'flash' | 'psram') =>
		refList.length
			? worst(refList.map((ref) => checkMemory(ref, kind)))
			: unverified(`no ${kind === 'flash' ? 'QSPI flash' : 'PSRAM'} found`);

	function checkCharger(): Finding {
		if (!charger || !config) return unverified(`no pin table for charger ${charger?.mpn ?? ''}`);
		const net = (pin: string) => padNet(charger, pin);
		const { pins } = config;
		const high = supplyNets(footprints, [net(pins.input), net(pins.system), net(pins.battery), io]);

		// The BQ2407x pulls CE, EN1 and EN2 down internally, so an open pin reads low there.
		const level = (pinNet: string): 'low' | 'gpio' | 'high' | 'unknown' => {
			if (isGround(pinNet)) return 'low';

			if (!connected(pinNet)) return config.family === 'BQ2407x' ? 'low' : 'unknown';

			if (gpioOn(pinNet) !== undefined) return 'gpio';

			if (high.has(pinNet) || resistorsTo(pinNet, (other) => high.has(other)).length) return 'high';

			return resistorsToGround(pinNet).length ? 'low' : 'unknown';
		};

		const enable = {
			low: pass('CE low'),
			gpio: pass('CE driven by a GPIO'),
			high: fail('CE is high, so the battery never charges'),
			unknown: unverified(`CE on ${net(pins.ce) || 'no net'}`)
		}[level(net(pins.ce))];

		const temperature = () => {
			const tsNet = net(pins.ts);

			if (!connected(tsNet)) return fail('TS floats, so the charger reads a cold fault');

			if (isGround(tsNet)) return fail('TS is grounded, so the charger reads a hot fault');

			const [sensor, extra] = resistorsToGround(tsNet, NTC);

			if (!sensor || extra || resistorsTo(tsNet, (other) => !isGround(other)).length)
				return unverified(`Check TS network on ${tsNet}`);

			const detail = `TS → ${sensor.ref} ${sensor.value} → GND`;
			const ohms = readOhms(sensor.value);

			if (ohms === 0) return fail(`${detail} shorts TS`);

			// Both chargers support a fixed 10 kΩ substitute for the pack thermistor.
			if (inRange(ohms, [9500, 10500])) return pass(detail);

			if (/^R\d/.test(sensor.ref) && ohms !== undefined && (ohms <= 500 || ohms >= 200000))
				return fail(`${detail} outside the charging temperature window`);

			return unverified(`${detail}, check thermistor curve`);
		};

		const program = (pin: string, label: string, ohms: OhmRange, k: number) => {
			const [resistor, extra] = resistorsToGround(net(pin));

			if (extra || chipsOn(new Set([net(pin)]), [charger]).length)
				return unverified(`Check ${label} programming network`);

			if (!resistor) return fail(`${label} has no resistor to GND`);

			const value = readOhms(resistor.value);

			if (value === undefined)
				return unverified(`${label} → ${resistor.ref} ${resistor.value}, value unreadable`);

			return inRange(value, ohms)
				? pass(
						`${label} → ${resistor.ref} ${resistor.value} (${Math.round((k / value) * 1000)} mA)`
					)
				: fail(`${label} → ${resistor.ref} ${resistor.value}, outside ${ohms.join('–')} Ω`);
		};

		if (config.family === 'BQ25185') {
			const ilimVset = (): Finding => {
				const [resistor] = resistorsToGround(net(config.pins.ilimVset));

				if (!resistor) return fail('ILIM/VSET has no resistor to GND, so charging is disabled');
				const value = readOhms(resistor.value);
				const label = `ILIM/VSET → ${resistor.ref} ${resistor.value}`;

				if (value === undefined) return unverified(`${label}, value unreadable`);

				if (value < 1500) return fail(`${label} holds the charger in battery-only mode`);

				if (value > 180_000) return fail(`${label} disables charging`);

				const match = [...BQ25185_4V2_ILIM].find(([ohms]) => Math.abs(value - ohms) <= ohms * 0.05);

				return match
					? pass(`${label} (4.2 V, input limit ${match[1]} mA)`)
					: unverified(`${label} doesn't select 4.2 V regulation`);
			};

			return worst([
				enable,
				temperature(),
				program(pins.iset, 'ISET', BQ25185.isetOhms, BQ25185.kIset),
				ilimVset()
			]);
		}

		return worst([
			enable,
			temperature(),
			program(pins.iset, 'ISET', BQ2407X.isetOhms, BQ2407X.kIset)
		]);
	}

	function checkRails(part: Footprint, power: readonly string[], ground: readonly string[]) {
		return worst(
			[...power, ...ground].map((number) => {
				const net = padNet(part, number);
				const detail = `${part.ref}.${number} on ${net || 'no net'}`;

				if (!connected(net) || ground.includes(number) !== isGround(net)) return fail(detail);

				return isGround(net) || ioSupply.has(net) ? pass(detail) : unverified(detail);
			})
		);
	}

	// PIO and software buses can use arbitrary GPIOs. Follow series termination but not
	// pull-ups or the RM2's 10 kΩ IRQ link as if they carried high-speed data.
	function checkBus(part: Footprint, pins: [string, string][], sharedData = false) {
		const used = new Map<string, string>();

		return worst(
			pins.map(([role, number]) => {
				const net = padNet(part, number);
				const label = `${part.ref}.${number} ${role}`;

				if (!connected(net) || isGround(net) || ioSupply.has(net))
					return fail(`${label} on ${net || 'no net'}`);

				const nets = new Set([net]);

				for (const resistor of resistorsTo(net, (other) => !isPower(footprints, other)))
					if (inRange(readOhms(resistor.value), [0, 1000])) nets.add(otherNet(resistor, net));

				const gpio = findGpio(nets);

				if (!gpio) {
					const via = chipsOn(nets, [part, rp2350]);

					return via.length || gpioOn(net) !== undefined
						? unverified(`${label} on ${net}, check intervening components`)
						: fail(`${label} on ${net} reaches no GPIO`);
				}

				const previous = used.get(gpio.number);

				if (previous && !(sharedData && previous === 'DI' && role === 'DO'))
					return fail(`${label} shares ${gpio.pin} with ${previous}`);
				used.set(gpio.number, role);

				return pass(`${label} on ${gpio.pin}`);
			})
		);
	}

	function checkSd(): Finding {
		const slot = byRef.get(refs.microSd ?? '');

		if (!slot || !rp2350) return unverified('no microSD socket or RP2350 found');

		// SPI needs DAT3 as CS. Native one-bit SD can leave it pulled high.
		const cs = padNet(slot, '2');
		const bus = Object.entries({ CLK: '5', CMD: '3', DAT0: '7' });

		if (gpioOn(cs) !== undefined || !resistorsTo(cs, (net) => ioSupply.has(net)).length)
			bus.push(['DAT3', '2']);

		return worst([checkRails(slot, [SD_POWER], ['6']), checkBus(slot, bus)]);
	}

	function checkRadio(): Finding {
		const radio = byRef.get(refs.wifiBle ?? '');
		const pins = radio && radioPins(radio);

		if (!radio || !pins || !rp2350) return unverified('no known radio module or RP2350 found');

		// ESP32-C3-WROOM-02 pin 8 is GPIO9. A permanent low forces download mode or an invalid strap.
		if (pins.family === 'C3' && isGround(padNet(radio, '8')))
			return fail(`${radio.ref}.8 holds GPIO9 low at reset, preventing SPI flash boot`);

		const enables = pins.enables.map((number) => {
			const net = padNet(radio, number);
			const detail = `${radio.ref}.${number} enable on ${net || 'no net'}`;

			if (!connected(net) || isGround(net)) return fail(detail);

			if (Object.values(pins.bus).some((pin) => padNet(radio, pin) === net))
				return fail(`${detail} shares a bus line`);

			return gpioOn(net) !== undefined ||
				ioSupply.has(net) ||
				resistorsTo(net, (other) => ioSupply.has(other)).length
				? pass(detail)
				: unverified(detail);
		});

		return worst([
			checkRails(radio, pins.power, pins.ground),
			...enables,
			checkBus(radio, Object.entries(pins.bus), pins.family === 'RM2')
		]);
	}

	function checkMonitor(): Finding {
		const pins = config?.pins;
		const [ref] = refs.batteryMonitoring ?? [];
		const top = byRef.get(ref ?? '');

		if (!charger || !pins || !rp2350 || !top || !/^R\d/.test(top.ref))
			return unverified('no known charger and ADC divider; check gauge or buffer separately');

		const battery = padNet(charger, pins.battery);
		const adc = rpPins.find((pad) => /\/ADC\d/.test(pad.pin) && pad.net && onNet(top, pad.net));

		if (!adc) return fail(`${top.ref} does not reach an ADC pin`);
		const source = otherNet(top, adc.net);

		if (
			!top.isPart ||
			!connected(source) ||
			!connected(battery) ||
			isGround(source) ||
			isGround(adc.net) ||
			ioSupply.has(adc.net)
		)
			return fail(`${top.ref} on ${source} and ${adc.net}, expected a cell divider`);

		if (source !== battery) {
			const chip = footprints.find(
				(part) =>
					part.isPart && /^Q\d/.test(part.ref) && onNet(part, source) && onNet(part, battery)
			);

			if (!chip) return unverified(`${source} is not charger BAT (${battery})`);

			// BSS8402DW complementary pair: NMOS sinks the PMOS gate, R pulls it back to BAT.
			if (!/^BSS8402DW/i.test(chip.mpn)) return unverified(`check ${chip.ref} switch pinout`);
			const net = (pin: string) => padNet(chip, pin);

			if (
				net('4') !== battery ||
				net('3') !== source ||
				!isGround(net('1')) ||
				isGround(net('2')) ||
				ioSupply.has(net('2')) ||
				net('5') !== net('6') ||
				gpioOn(net('2')) === undefined ||
				!resistorsTo(net('5'), (other) => other === battery).length
			)
				return fail(`${chip.ref} cannot switch BAT into ${top.ref} under GPIO control`);
		}

		const [bottom, extra] = resistorsToGround(adc.net);

		if (!bottom) return fail(`${adc.pin} has no divider resistor to ground`);
		const high = readOhms(top.value);
		const low = readOhms(bottom.value);

		if (extra || high === undefined || low === undefined)
			return unverified(`check divider values at ${adc.pin}`);

		if (!high || !low) return fail(`${top.ref}/${bottom.ref} has a zero-ohm leg`);
		const volts = (BATTERY_FULL_VOLTS * low) / (high + low);
		const detail = `${battery} via ${top.ref}/${bottom.ref} to ${adc.pin}: ${volts.toFixed(2)} V at full charge`;

		return volts > 3.3 ? fail(`${detail}, above ADC range`) : pass(detail);
	}

	function checkQwiic(ref: string): Finding {
		const qwiic = byRef.get(ref);

		if (!qwiic) return unverified(`${ref} not on the board`);
		const net = (role: keyof typeof QWIIC_PADS) => padNet(qwiic, QWIIC_PADS[role]);
		const vcc = net('vcc');

		// STEMMA QT accepts 3–5 V on pin 2; only Qwiic needs 3.3 V.
		const supply =
			!connected(vcc) || isGround(vcc)
				? fail(`pin 2 on ${vcc || 'no net'}`)
				: ioSupply.has(vcc)
					? pass(`pin 2 on ${vcc}`)
					: unverified(`pin 2 on ${vcc}, not the RP2350's IOVDD rail`);

		const [sda, scl] = [gpioOn(net('sda')), gpioOn(net('scl'))];

		const bus = () => {
			if (net('sda') && net('sda') === net('scl')) return fail('SDA and SCL shorted');

			if (sda === undefined || scl === undefined) {
				const chips = chipsOn(new Set([...reach(net('sda')), ...reach(net('scl'))]), [qwiic]);

				return chips.length
					? unverified(`SDA and SCL go through ${chips.join(', ')}`)
					: fail(
							`SDA (${net('sda') || 'no net'}) or SCL (${net('scl') || 'no net'}) reaches no GPIO`
						);
			}

			if (sda === scl) return fail(`SDA and SCL share GPIO${sda}`);

			return sda % 2 === 0 && scl % 4 === (sda % 4) + 1
				? pass(`SDA on GPIO${sda}, SCL on GPIO${scl} (I2C${(sda % 4) / 2})`)
				: unverified(
						`SDA on GPIO${sda}, SCL on GPIO${scl}; no I²C block pairs them, so it needs PIO`
					);
		};

		return worst([
			isGround(net('gnd')) ? pass('pin 1 grounded') : fail(`pin 1 on ${net('gnd') || 'no net'}`),
			supply,
			bus()
		]);
	}

	const leds = refs.rgbLed.flatMap((ref) => byRef.get(ref) ?? []);

	const ledPads = (led: Footprint) => {
		const table = LED_PADS.find(([pattern]) => pattern.test(led.mpn))?.[1];

		const pinName = (pad: { pinFunction: string }) => pad.pinFunction.replace(/_\d+$/, '');

		const byFunction = (role: LedRole) =>
			terminals(led).find((pad) => LED_FUNCTIONS[role].test(pinName(pad)))?.net ?? '';

		const named = Object.values(LED_FUNCTIONS).every((pattern) =>
			terminals(led).some((pad) => pattern.test(pinName(pad)))
		);

		return table ? (role: LedRole) => padNet(led, table[role]) : named ? byFunction : undefined;
	};

	function checkLed(led: Footprint): Finding {
		const net = ledPads(led);

		if (!net) return unverified(`${led.ref} pinout unknown`);
		const [dataIn, dataOut, vdd, vss] = [net('dataIn'), net('dataOut'), net('vdd'), net('vss')];
		const gpio = gpioOn(dataIn);

		if (dataIn && dataIn === dataOut) return fail(`${led.ref} data input shorted to output`);
		const system = charger && config && padNet(charger, config.pins.system);

		if (connected(vdd) && !isGround(vdd) && !ioSupply.has(vdd) && vdd !== system)
			return unverified(`${led.ref} supply source unknown on ${vdd}`);
		const chained = leds.some((other) => other !== led && ledPads(other)?.('dataOut') === dataIn);

		const data = () => {
			if (gpio !== undefined) return pass(`${led.ref} DIN on GPIO${gpio}`);

			if (chained && connected(dataIn)) return pass(`${led.ref} DIN chained from another LED`);
			const outGpio = gpioOn(dataOut);

			if (outGpio !== undefined)
				return fail(`${led.ref} data out is on GPIO${outGpio}, DIN on ${dataIn}`);
			const chips = chipsOn(reach(dataIn), [led]);

			return chips.length
				? unverified(`${led.ref} DIN comes from ${chips.join(', ')}`)
				: fail(`${led.ref} DIN (${dataIn || 'no net'}) reaches no GPIO`);
		};

		return worst([
			data(),
			isGround(vss) ? pass('VSS grounded') : fail(`${led.ref} VSS on ${vss || 'no net'}`),
			connected(vdd) && !isGround(vdd)
				? pass(`VDD on ${vdd}`)
				: fail(`${led.ref} VDD on ${vdd || 'no net'}`)
		]);
	}

	const needs = (found: boolean, check: () => Finding, missing: string) =>
		found ? check() : unverified(missing);

	return {
		usbPower: needs(!!connector, checkUsbPower, 'no USB-C connector found'),
		usbCc: needs(!!connector, checkUsbCc, 'no USB-C connector found'),
		usbData: needs(!!connector && !!rp2350, checkUsbData, 'no USB-C connector or RP2350 found'),
		isolation: checkIsolation(),
		boot: needs(!!rp2350, checkBoot, 'no RP2350 found'),
		battery: battery(board, refs),
		regulator: regulator(board, refs),
		supplies: needs(!!rp2350, checkSupplies, 'no RP2350 found'),
		coreRegulator: needs(!!rp2350, checkCoreRegulator, 'no RP2350 found'),
		flash: needs(!!rp2350, () => checkMemories(refs.flash, 'flash'), 'no RP2350 found'),
		psram: needs(!!rp2350, () => checkMemories(refs.psram, 'psram'), 'no RP2350 found'),
		charger: checkCharger(),
		microSd: checkSd(),
		wifiBle: checkRadio(),
		batteryMonitoring: checkMonitor(),
		qwiic: needs(
			!!rp2350 && refs.qwiic.length > 0,
			() => worst(refs.qwiic.map(checkQwiic)),
			'no Qwiic connector or RP2350 found'
		),
		rgbLed: needs(
			!!rp2350 && leds.length > 0,
			() => worst(leds.map(checkLed)),
			'no RGB LED or RP2350 found'
		)
	};
}
