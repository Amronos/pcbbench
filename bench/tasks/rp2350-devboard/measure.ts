import { Effect, Record } from 'effect';
import { byRef, type Copper, type Footprint, type Point } from '../../board.ts';
import { refsMatching } from '../../bom.ts';
import {
	boundingBox,
	cross,
	distance,
	dot,
	EDGE_MM,
	isDeepInside,
	polygonsOverlap,
	round,
	segmentToPolygon,
	sub,
	trackLength
} from '../../geometry.ts';
import { CheckError, type CheckedRun } from '../../measure.ts';
import {
	acrossEsd,
	isGround,
	isResistor,
	isTwoTerminal,
	onNet,
	otherNet,
	readOhms,
	terminals
} from '../../netlist.ts';
import { checkGates } from './gates.ts';
import { checkLayout } from './layout.ts';
import { rp2350Pin } from './pins.ts';

const FEATURES = {
	rp2350: /\b(RP235[04]|SC151[0-2]|SC1509)/i,
	qspiFlash: /\b(W25Q|GD25|IS25[LW]P|AT25SF|MX25|S25FL|PY25|ZB25|BY25)/i,
	psram: /\b(APS6404|APS1604|LY68L|IPS6404|ESP-PSRAM)/i,
	usbC: /\b(TYPE-C|USB4105|USB4085|USB4110|GCT-USB4)/i,
	wifiBle: /\b(RMC20452|SC1169|CYW43439|ESP32-(C3|C5|C6|C61|S3)|ESP32-WROOM-32|NINA-W1)/i,
	microSd: /\b(104031|DM3[A-Z]|MEM2051|MEM2067|TF-01A)/i,
	qwiic: /\b[SB]M04B-SRSS/i,
	rgbLed: /\b(WS281[0-9]|SK6812|SK6805|APA102|SK9822|XL-\d+RGBC-WS|LC8812|IN-PI)/i
};

const POWER_PATH_CHARGERS =
	/\b(BQ2407[2-9]|BQ2423[0-2]|BQ2510[01]|BQ2512|BQ2515|BQ2518|BQ2560|BQ2561|BQ2562|BQ2589|BQ2429[5-7]|BQ2419|BQ21080|MCP73871|LTC4085|LTC4067|LTC4089|LTC4155|SGM4151)/i;

const FUEL_GAUGES = /\b(MAX1704|MAX1720|BQ27\d|LC709203|STC3100|CW201)/i;
const BATTERY_NET = /BAT|LIPO|CELL/i;

const POWER_PINS = [
	'IOVDD',
	'DVDD',
	'QSPI_IOVDD',
	'USB_OTP_VDD',
	'ADC_AVDD',
	'VREG_VIN',
	'VREG_AVDD'
];

// Hardware design with RP2350 only asks for decoupling "close to the power pins". Raspberry Pi's RP2350A and RP2350B
// Minimal boards, whose capacitors it calls "slightly further away from the chip than is optimal", reach every power
// pin within 3.19 and 3.63 mm, pad center to pad center. See bench/calibration.
const DECOUPLING_MAX_MM = 3.7;
const BATTERY_FULL_VOLTS = 4.2;

// D+ and D- segments further apart than this don't count as running side by side.
const PAIR_GAP_MAX_MM = 2;

export type Rp2350Run = CheckedRun & {
	rp2350s: Footprint[];
	adcNets: Set<string>;
};

function checkFeatures({ bom, footprints, adcNets }: Rp2350Run) {
	const status = (refs: string[]) => ({ status: refs.length ? 'found' : 'needsReview', refs });

	const switchedNets = new Set(
		footprints.flatMap((footprint) => {
			const channel = footprint.pads.filter((pad) => !/^G/i.test(pad.pinFunction));

			return /^Q\d/.test(footprint.ref) && channel.some((pad) => BATTERY_NET.test(pad.net))
				? channel.map((pad) => pad.net).filter((net) => !isGround(net))
				: [];
		})
	);

	// A divider: a resistor from a battery net, or a transistor switching one, to an ADC input.
	const dividers = footprints.filter(
		(footprint) =>
			/^R\d/.test(footprint.ref) &&
			footprint.pads.some((pad) => adcNets.has(pad.net)) &&
			footprint.pads.some(
				(pad) => !adcNets.has(pad.net) && (BATTERY_NET.test(pad.net) || switchedNets.has(pad.net))
			)
	);

	return {
		...Record.map(FEATURES, (pattern) => status(refsMatching(bom.lines, pattern))),
		chargerWithPowerPath: status(refsMatching(bom.lines, POWER_PATH_CHARGERS)),
		batteryMonitoring: status(
			[...refsMatching(bom.lines, FUEL_GAUGES), ...dividers.map((divider) => divider.ref)].sort(
				byRef
			)
		)
	};
}

export type Features = ReturnType<typeof checkFeatures>;

export function checkDecoupling({ footprints }: CheckedRun, rp2350: Footprint) {
	const capacitors = footprints.filter(
		(footprint) => isTwoTerminal(footprint, 'C') && footprint.pads.some((pad) => isGround(pad.net))
	);

	const pins = rp2350.pads
		.filter((pad) => POWER_PINS.includes(rp2350Pin(pad)))
		.map((pin) => {
			const [nearest] = capacitors
				.filter((capacitor) => onNet(capacitor, pin.net))
				.map((capacitor) => ({
					capacitor: capacitor.ref,
					mm: Math.min(...terminals(capacitor).map((pad) => distance(pad, pin)))
				}))
				.sort((a, b) => a.mm - b.mm);

			return {
				pin: rp2350Pin(pin),
				pad: pin.number,
				net: pin.net,
				capacitor: nearest?.capacitor ?? null,
				mm: nearest ? round(nearest.mm) : null
			};
		});

	return {
		maxMm: DECOUPLING_MAX_MM,
		pinsWithin: pins.filter((pin) => pin.mm !== null && pin.mm <= DECOUPLING_MAX_MM).length,
		powerPins: pins.length,
		pins
	};
}

const parseOhms = Effect.fnUntraced(function* (value: string) {
	const ohms = readOhms(value);

	if (ohms === undefined)
		return yield* new CheckError({ message: `Can't read a resistance from "${value}"` });

	return ohms;
});

const checkBatteryDivider = Effect.fnUntraced(function* (
	{ footprints, byReference, adcNets }: Rp2350Run,
	features: Features
) {
	const [gauges, found] = [
		features.batteryMonitoring.refs.filter((ref) => !/^R\d/.test(ref)),
		features.batteryMonitoring.refs.filter((ref) => /^R\d/.test(ref))
	];

	const chargers = features.chargerWithPowerPath.refs.flatMap((ref) => byReference.get(ref) ?? []);

	const batteryNets = new Set(
		chargers
			.flatMap((charger) => charger.pads.map((pad) => pad.net))
			.filter((net) => BATTERY_NET.test(net))
	);

	// A transistor or load switch between a battery net and the divider.
	const switchOf = (net: string) =>
		footprints.find(
			(footprint) =>
				/^[QU]\d/.test(footprint.ref) &&
				!chargers.includes(footprint) &&
				onNet(footprint, net) &&
				footprint.pads.some((pad) => batteryNets.has(pad.net))
		)?.ref ?? null;

	const dividerAt = (midpoint: string) => {
		const resistors = footprints.filter(
			(footprint) => isResistor(footprint) && onNet(footprint, midpoint)
		);

		const bottom = resistors.find((resistor) => isGround(otherNet(resistor, midpoint)));

		const top = resistors.find(
			(resistor) =>
				resistor !== bottom &&
				(batteryNets.has(otherNet(resistor, midpoint)) || switchOf(otherNet(resistor, midpoint)))
		);

		return top && bottom ? { top, bottom, source: otherNet(top, midpoint) } : null;
	};

	const dividers = yield* Effect.forEach(found, (ref) =>
		Effect.gen(function* () {
			const resistor = byReference.get(ref)!;
			const adcNet = resistor.pads.find((pad) => adcNets.has(pad.net))?.net ?? '';
			const direct = dividerAt(adcNet);

			// Some boards buffer the divider with an op-amp, and the resistor checkFeatures finds is on its output.
			const buffer = direct
				? null
				: footprints.find(
						(footprint) =>
							/^U\d/.test(footprint.ref) && onNet(footprint, otherNet(resistor, adcNet))
					);

			const divider =
				direct ??
				buffer?.pads.map((pad) => (isGround(pad.net) ? null : dividerAt(pad.net))).find(Boolean);

			if (!divider)
				return yield* new CheckError({ message: `No battery divider found around ${ref}` });

			const [topOhms, bottomOhms] = yield* Effect.all([
				parseOhms(divider.top.value),
				parseOhms(divider.bottom.value)
			]);

			return {
				top: divider.top.ref,
				bottom: divider.bottom.ref,
				topOhms,
				bottomOhms,
				bufferedBy: buffer?.ref ?? null,
				microampsAtFullCharge: round((BATTERY_FULL_VOLTS / (topOhms + bottomOhms)) * 1e6),
				switchedBy: batteryNets.has(divider.source) ? null : switchOf(divider.source)
			};
		})
	);

	return { fuelGauges: gauges, dividers };
});

// Edge-coupled differential impedance from the IPC-2141 closed forms, with h the dielectric to the nearest plane:
// microstrip Z0 = 87/√(εr+1.41)·ln(5.98h/(0.8w+t)) and Zdiff = 2·Z0·(1−0.48·e^(−0.96s/h)); stripline, between planes b apart,
// Z0 = 60/√εr·ln(4b/(0.67π(0.8w+t))) and Zdiff = 2·Z0·(1−0.347·e^(−2.9s/b)).
function differentialImpedance(
	stackup: Copper['stackup'],
	layer: string,
	width: number,
	gap: number
) {
	const index = stackup.findIndex((entry) => entry.name === layer);

	if (index < 0) return null;
	const thickness = stackup[index]!.thickness;

	const dielectricToPlane = (step: number) => {
		let h = 0;
		let hTimesEr = 0;

		for (let i = index + step; stackup[i]; i += step) {
			const entry = stackup[i]!;

			if (entry.type === 'copper') return { h, er: hTimesEr / h };

			if (['core', 'prepreg'].includes(entry.type)) {
				h += entry.thickness;
				hTimesEr += entry.thickness * entry.epsilonR;
			}
		}

		return null;
	};

	const [above, below] = [dielectricToPlane(-1), dielectricToPlane(1)];
	const effectiveWidth = 0.8 * width + thickness;

	if (above && below) {
		const b = above.h + below.h + thickness;
		const er = (above.er * above.h + below.er * below.h) / (above.h + below.h);

		return round(
			2 *
				(60 / Math.sqrt(er)) *
				Math.log((4 * b) / (0.67 * Math.PI * effectiveWidth)) *
				(1 - 0.347 * Math.exp((-2.9 * gap) / b)),
			1
		);
	}

	const plane = above ?? below;

	if (!plane) return null;

	return round(
		2 *
			(87 / Math.sqrt(plane.er + 1.41)) *
			Math.log((5.98 * plane.h) / effectiveWidth) *
			(1 - 0.48 * Math.exp((-0.96 * gap) / plane.h)),
		1
	);
}

export const checkUsb = Effect.fnUntraced(function* (
	{ footprints, copper }: CheckedRun,
	rp2350: Footprint,
	connector: Footprint
) {
	const onConnector = (net: string) => onNet(connector, net);

	const line = Effect.fnUntraced(function* (pin: string) {
		const net = rp2350.pads.find((pad) => rp2350Pin(pad) === pin)?.net ?? '';

		if (!net) return yield* new CheckError({ message: `${rp2350.ref} has no ${pin} net` });

		if (onConnector(net)) return [net];

		for (const resistor of footprints) {
			if (!isResistor(resistor) || !onNet(resistor, net)) continue;

			const far = otherNet(resistor, net);

			if (onConnector(far)) return [far, net];

			const connectorNet = acrossEsd(footprints, far).find(onConnector);

			if (connectorNet) return [connectorNet, far, net];
		}

		return yield* new CheckError({
			message: `No series resistor from ${net} to ${connector.ref}`
		});
	});

	const [plus, minus] = yield* Effect.all([line('USB_DP'), line('USB_DM')]);
	const tracksOn = (nets: string[]) => copper.tracks.filter((track) => nets.includes(track.net));

	const length = (nets: string[]) =>
		round(tracksOn(nets).reduce((sum, track) => sum + trackLength(track), 0));

	// Straight D+ and D- segments that run side by side, grouped by layer, width and gap.
	const coupled = new Map<
		string,
		{ layer: string; widthMm: number; gapMm: number; lengthMm: number }
	>();

	for (const a of tracksOn(plus).filter((track) => !track.mid)) {
		const direction = sub(a.end, a.start);
		const aLength = Math.hypot(direction.x, direction.y);

		if (!aLength) continue;
		const unit = { x: direction.x / aLength, y: direction.y / aLength };

		for (const b of tracksOn(minus).filter((track) => !track.mid && track.layer === a.layer)) {
			const bLength = distance(b.start, b.end);

			if (!bLength || Math.abs(cross(unit, sub(b.end, b.start))) / bLength > 0.02) continue;
			const gap = round(Math.abs(cross(unit, sub(b.start, a.start))) - (a.width + b.width) / 2);
			const along = [dot(unit, sub(b.start, a.start)), dot(unit, sub(b.end, a.start))];
			const overlap = Math.min(aLength, Math.max(...along)) - Math.max(0, Math.min(...along));

			if (gap > PAIR_GAP_MAX_MM || overlap <= 0) continue;
			const widthMm = round((a.width + b.width) / 2, 3);
			const key = `${a.layer} ${widthMm} ${gap}`;
			const run = coupled.get(key) ?? { layer: a.layer, widthMm, gapMm: gap, lengthMm: 0 };
			coupled.set(key, { ...run, lengthMm: run.lengthMm + overlap });
		}
	}

	const [pair] = [...coupled.values()].sort((a, b) => b.lengthMm - a.lengthMm);
	const [plusMm, minusMm] = [length(plus), length(minus)];

	const onBoth = (footprint: Footprint) =>
		[plus, minus].every((nets) => footprint.pads.some((pad) => nets.includes(pad.net)));

	const lineDiodes = [plus, minus].map((nets) =>
		footprints.filter(
			(footprint) =>
				isTwoTerminal(footprint, 'D') &&
				footprint.pads.some((pad) => nets.includes(pad.net)) &&
				footprint.pads.some((pad) => isGround(pad.net))
		)
	);

	return {
		dPlusNets: plus,
		dMinusNets: minus,
		dPlusMm: plusMm,
		dMinusMm: minusMm,
		mismatchMm: round(Math.abs(plusMm - minusMm)),
		vias: copper.vias.filter((via) => [...plus, ...minus].includes(via.net)).length,
		pair: pair ? { ...pair, lengthMm: round(pair.lengthMm) } : null,
		differentialOhms: pair
			? differentialImpedance(copper.stackup, pair.layer, pair.widthMm, pair.gapMm)
			: null,
		esd: [
			...footprints.filter(
				(footprint) => footprint !== rp2350 && footprint !== connector && onBoth(footprint)
			),
			...(lineDiodes.every((diodes) => diodes.length) ? lineDiodes.flat() : [])
		].map((footprint) => footprint.ref)
	};
});

function checkAntennaKeepout({ footprints, copper }: CheckedRun, module: Footprint) {
	const moduleArea = boundingBox(module.courtyard);

	const keepouts = [
		...module.zones.map((zone) => ({ owner: module.ref, zone })),
		...copper.zones.map((zone) => ({ owner: 'board', zone }))
	].filter(
		({ zone }) =>
			zone.notAllowed.some((item) => item !== 'footprints') &&
			polygonsOverlap(zone.outline, moduleArea)
	);

	return {
		module: module.ref,
		keepouts: keepouts.map(({ owner, zone }) => {
			const enters = (a: Point, b: Point, width: number) =>
				segmentToPolygon(a, b, zone.outline) < width / 2 - EDGE_MM;

			return {
				owner,
				name: zone.name,
				layers: zone.layers,
				notAllowed: zone.notAllowed,
				copperInside: {
					tracks: copper.tracks.filter((track) => enters(track.start, track.end, track.width))
						.length,
					vias: copper.vias.filter((via) => enters(via, via, via.size)).length,
					zoneFills: [
						...new Set(
							copper.zones.flatMap((other) =>
								other.fills
									.filter((fill) => polygonsOverlap(fill.outline, zone.outline))
									.map((fill) => `${other.net || 'no net'} on ${fill.layer}`)
							)
						)
					],
					pads: footprints
						.filter((footprint) => footprint !== module)
						.flatMap((footprint) =>
							footprint.pads
								.filter((pad) => pad.type !== 'np_thru_hole' && isDeepInside(pad, zone.outline))
								.map((pad) => `${footprint.ref}.${pad.number}`)
						)
				}
			};
		})
	};
}

const checkDesign = Effect.fn('checkDesign')(function* (run: Rp2350Run, features: Features) {
	const [rp2350, connector, module] = [
		run.rp2350s[0],
		...[FEATURES.usbC, FEATURES.wifiBle].map((pattern) =>
			run.byReference.get(refsMatching(run.bom.lines, pattern)[0] ?? '')
		)
	];

	if (!rp2350 || !connector || !module)
		return yield* new CheckError({
			message: 'The design checks need the RP2350, USB-C connector and Wi-Fi module'
		});

	if (
		!rp2350.pads.some((pad) => pad.pinFunction) &&
		rp2350.pads.some((pad) => Number(pad.number) > 61)
	)
		return yield* new CheckError({
			message: `${rp2350.ref} names no pin functions and isn't an RP2350A`
		});

	return {
		decoupling: checkDecoupling(run, rp2350),
		battery: yield* checkBatteryDivider(run, features),
		usb: yield* checkUsb(run, rp2350, connector),
		antennaKeepout: checkAntennaKeepout(run, module)
	};
});

export const measure = Effect.fn('measure')(function* (run: CheckedRun) {
	const { bom, byReference } = run;

	const rp2350s = refsMatching(bom.lines, FEATURES.rp2350).flatMap(
		(ref) => byReference.get(ref) ?? []
	);

	const adcPinNets = new Set(
		run.footprints.flatMap((footprint) =>
			footprint.pads.flatMap((pad) =>
				/ADC\d/i.test(rp2350s.includes(footprint) ? rp2350Pin(pad) : pad.pinFunction)
					? [pad.net]
					: []
			)
		)
	);

	// Some boards isolate the ADC pin from the divider with a transistor, so its non-gate pads also carry the midpoint.
	const adcNets = new Set([
		...adcPinNets,
		...run.footprints.flatMap((footprint) =>
			/^Q\d/.test(footprint.ref) && footprint.pads.some((pad) => adcPinNets.has(pad.net))
				? footprint.pads.filter((pad) => !/^G/i.test(pad.pinFunction)).map((pad) => pad.net)
				: []
		)
	]);

	const augmented: Rp2350Run = { ...run, rp2350s, adcNets };
	const features = checkFeatures(augmented);
	const design = yield* checkDesign(augmented, features);

	return {
		features,
		design,
		gates: checkGates(augmented, features),
		layout: checkLayout(augmented, features, [...design.usb.dPlusNets, ...design.usb.dMinusNets])
	};
});
