import { Effect, Schema } from 'effect';
import type { Footprint } from '../board.ts';
import { rp2350Pin } from '../tasks/rp2350-devboard/pins.ts';
import { bypass, SimulationError } from './bank.ts';

export const powerBoards = [
	'backplane--gpt-6.3-astra/output/boards/Orbit/Orbit.kicad_pcb',
	'backplane--opus-5.6/output/boards/rp2350-devboard/rp2350-devboard.kicad_pcb',
	'claude-code--opus-5.6/output/kestrel2350.kicad_pcb',
	'codex--gpt-6.3-astra/output/Kestrel.kicad_pcb',
	'sprocket--gpt-6.3-astra/output/Lumen.kicad_pcb',
	'sprocket--opus-5.6/output/kestrel.kicad_pcb'
];

const unsupported = (message: string) => new SimulationError({ message });

const pin = (part: Footprint, number: string) =>
	part.pads.find((pad) => pad.number === number)?.net ?? '';

function resistorBetween(part: Footprint, a: string, b: string) {
	return (
		/^R\d+$/.test(part.ref) &&
		part.pads.some((pad) => pad.net === a) &&
		part.pads.some((pad) => pad.net === b)
	);
}

const resistor = Effect.fn('resistor')(function* (
	parts: readonly Footprint[],
	a: string,
	b: string
) {
	const [part, duplicate] = parts.filter(
		(part) => part.pads.length === 2 && resistorBetween(part, a, b)
	);

	if (!a || !b || a === b || !part || duplicate)
		return yield* unsupported(`Expected one resistor between ${a} and ${b}`);

	const match = /^(\d+(?:\.\d+)?)\s*([kKM])(?:R|Ω)?$/.exec(part.value.trim());

	if (!match) return yield* unsupported(`Unsupported resistance ${part.ref}`);

	const ohms = Number(match[1]) * (match[2] === 'M' ? 1e6 : 1000);

	if (ohms < 1000 || ohms > 1e6) return yield* unsupported(`Out of range ${part.ref}`);

	return { ref: part.ref, ohms };
});

export const extract = Effect.fn('extract')(function* (footprints: readonly Footprint[]) {
	const parts = footprints.filter((part) => part.isPart);

	const one = (pattern: RegExp) => {
		const [part, duplicate] = parts.filter((part) => pattern.test(part.value));

		return duplicate ? undefined : part;
	};

	const flash = one(/^W25Q(?:64|128)JV/);
	const mcu = one(/^RP2350[AB]$/);
	const charger = one(/^(?:BQ24074(?:RGTR?)?|BQ25185)$/);

	if (!flash || !mcu || !charger)
		return yield* unsupported('Expected one flash, MCU and supported charger');

	const rail = pin(flash, '8');
	const ground = pin(flash, '4');
	const bat = pin(charger, '2');

	if (
		!rail ||
		!ground ||
		!bat ||
		new Set([rail, ground, bat]).size !== 3 ||
		pin(charger, '5') !== ground
	)
		return yield* unsupported('Invalid flash or battery rails');

	const gate = one(/^BSS8402DW$/);

	if (gate && pin(gate, '4') !== bat) return yield* unsupported('Unexpected monitor switch');

	const source = gate ? pin(gate, '3') : bat;

	const [adc, extra] = mcu.pads.filter(
		(pad) =>
			/\/ADC\d/.test(rp2350Pin(mcu, pad)) &&
			parts.some((part) => resistorBetween(part, source, pad.net))
	);

	if (!adc || extra || !adc.net) return yield* unsupported('Expected a single battery ADC divider');

	const upper = yield* resistor(parts, source, adc.net);
	const lower = yield* resistor(parts, adc.net, ground);
	const filter = yield* bypass(parts, adc.net, ground);
	const supply = yield* bypass(parts, rail, ground);

	let charge = null;

	if (charger.value.startsWith('BQ24074')) {
		const system = pin(charger, '10');
		const en = pin(charger, '6');

		if (
			!system ||
			system === ground ||
			pin(charger, '11') !== system ||
			pin(charger, '3') !== bat ||
			pin(charger, '4') !== ground
		)
			return yield* unsupported('Unexpected BQ24074 power path');

		if (en !== system) {
			const pullUp = yield* resistor(parts, pin(charger, '13'), en);
			const pullDown = yield* resistor(parts, en, ground);

			if (pullUp.ohms !== 10000 || pullDown.ohms !== 10000)
				return yield* unsupported('Unexpected EN1 divider');
		}

		const ts = yield* resistor(parts, pin(charger, '1'), ground);

		if (ts.ohms !== 10000) return yield* unsupported('Unexpected TS bias');

		const iset = yield* resistor(parts, pin(charger, '16'), ground);
		const battery = yield* bypass(parts, bat, ground);

		charge = { iset, battery };
	}

	return {
		rail,
		supply,
		charger: charger.ref,
		model: charger.value,
		charge,
		adc: `${mcu.ref}.${adc.number}`,
		switch: gate?.ref,
		upper,
		lower,
		filter
	};
});

type Inputs = Effect.Success<ReturnType<typeof extract>>;

const totalUf = (caps: Inputs['supply']) =>
	Number(caps.reduce((sum, cap) => sum + cap.uF, 0).toFixed(4));

export function powerDeck(input: Inputs, stepUs: number) {
	const { charge, upper, lower } = input;
	const threshold = (4.2 * 0.99 * lower.ohms) / (upper.ohms + lower.ohms);

	return `Independent RP2350 rail, monitor and CC budget fixtures
Vreg reg 0 PWL(0 0 1m 3.3)
Rfeed reg rail 0.2
Crail rail 0 ${totalUf(input.supply)}u
Iload rail 0 PWL(0 0 2m 0 2.001m 0.4 2.021m 0.4 2.022m 0)
Vfull full 0 PWL(0 0 1u 4.2)
Rtop full adc ${upper.ohms}
Rbottom adc 0 ${lower.ohms}
Cfilter adc 0 ${totalUf(input.filter)}u
${
	charge
		? `Vcell cell 0 3.7
Rcell bat cell 0.1
Cbat bat 0 ${totalUf(charge.battery)}u
Vdemand demand 0 PWL(0 0.05 2m 0.05 2.001m 0.35 3m 0.35 3.001m 0.05)
Bcc 0 bat I=min(890/${charge.iset.ohms},0.45-v(demand))
.meas tran light find i(Vcell) at=1m
.meas tran heavy find i(Vcell) at=2.9m
.meas tran restored find i(Vcell) at=4m`
		: ''
}
.options reltol=1e-7
.tran ${stepUs}u 260m 0 ${stepUs}u
.meas tran start when v(rail)=2.97 rise=1
.meas tran minimum min v(rail) from=2m to=2.1m
.meas tran finalrail find v(rail) at=3m
.meas tran monitor find v(adc) at=10m
.meas tran settled when v(adc)=${threshold} rise=1
.end
`;
}

export const powerMeasurements = Schema.decodeUnknownEffect(
	Schema.Struct({
		start: Schema.Finite,
		minimum: Schema.Finite,
		finalrail: Schema.Finite,
		monitor: Schema.Finite,
		settled: Schema.Finite,
		light: Schema.optionalKey(Schema.Finite),
		heavy: Schema.optionalKey(Schema.Finite),
		restored: Schema.optionalKey(Schema.Finite)
	})
);

type Measurements = Effect.Success<ReturnType<typeof powerMeasurements>>;

export const verify = Effect.fn('verify')(function* (
	input: Inputs,
	coarse: Measurements,
	fine: Measurements
) {
	const upper = input.upper.ohms;
	const lower = input.lower.ohms;
	const parallelOhms = (upper * lower) / (upper + lower);
	const tau = parallelOhms * totalUf(input.filter) * 1e-6;

	if (
		Math.abs(fine.settled - Math.log(100) * tau - 0.5e-6) > 2e-6 ||
		Math.abs(fine.finalrail - 3.3) > 0.0001 ||
		Math.abs(fine.minimum - coarse.minimum) > 0.0001 ||
		Math.abs(fine.monitor - coarse.monitor) > 0.0001 ||
		Math.abs(fine.start - coarse.start) > 1e-6
	)
		return yield* unsupported('Inconsistent rail or divider transient');

	let charging = null;

	if (input.charge) {
		const isetOhm = input.charge.iset.ohms;
		const expected = Math.min(890 / isetOhm, 0.4);

		for (const sample of [coarse, fine]) {
			if (
				sample.light === undefined ||
				sample.heavy === undefined ||
				sample.restored === undefined ||
				Math.abs(sample.light - expected) > 1e-5 ||
				Math.abs(sample.heavy - 0.1) > 1e-5 ||
				Math.abs(sample.restored - expected) > 1e-5
			)
				return yield* unsupported('Unexpected CC budget or recovery');
		}

		charging = { isetOhm, lightA: fine.light, heavyA: fine.heavy };
	}

	return {
		supplyUf: totalUf(input.supply),
		startup90Us: Math.round(fine.start * 1e6),
		loadMinV: fine.minimum,
		adcAt10msV: fine.monitor,
		adc99Ms: Number((fine.settled * 1000).toFixed(3)),
		charging
	};
});
