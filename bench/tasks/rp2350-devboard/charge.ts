import type { Footprint } from '../../board.ts';
import { isResistor, onNet, otherNet, readOhms } from '../../netlist.ts';
import type { Finding } from './circuit.ts';
import type { findCharger } from './pins.ts';

// SLUSF65B, table 6-1. Intermediate resistor values have no documented decoding windows.
const straps = new Map<number, [volts: number, milliamps: number]>([
	[130_000, [4.1, 500]],
	[100_000, [4.1, 1100]],
	[75_000, [4.4, 500]],
	[56_000, [4.4, 1100]],
	[43_000, [4.35, 500]],
	[33_000, [4.35, 1100]],
	[24_000, [4.2, 100]],
	[18_000, [4.2, 500]],
	[13_000, [4.2, 1100]],
	[9100, [4.05, 500]],
	[6800, [4.05, 1100]],
	[5100, [3.65, 1100]],
	[3600, [3.6, 500]],
	[2400, [3.6, 1100]]
]);

export function chargeSettings(
	parts: readonly Footprint[],
	charger: Footprint,
	config: NonNullable<ReturnType<typeof findCharger>>
) {
	const pin = (number: string) => charger.pads.find((p) => p.number === number)?.net ?? '';
	const bq2407 = config.family === 'BQ2407x';
	const ground = pin(bq2407 ? '8' : '5');

	// Infinity denotes a known open, not an unreadable or actively driven network.
	function strap(number: string) {
		const name = pin(number);

		if (!name || name.startsWith('unconnected-')) return Infinity;

		if (name === ground) return 0;

		if (charger.pads.some((p) => p.net === name && p.number !== number)) return;
		const [r, extra] = parts.filter((p) => p !== charger && onNet(p, name));

		if (!r) return Infinity;

		if (!extra && isResistor(r) && otherNet(r, name) === ground) return readOhms(r.value);
	}

	const iset = strap(config.pins.iset);
	const limit = strap(bq2407 ? config.pins.ilim : config.pins.ilimVset);
	const label = bq2407 ? 'ILIM' : 'ILIM/VSET';
	const setting = limit === undefined ? undefined : straps.get(limit);
	const volts = bq2407 ? (/^BQ24079/i.test(charger.mpn) ? 4.1 : 4.2) : setting?.[0];
	const maxVolts = bq2407 ? (volts === 4.1 ? 4.141 : 4.23) : volts && volts * 1.005;
	const disabled = limit !== undefined && limit > 180_000;
	const usbLimit = disabled ? 500 : setting?.[1];

	function startup(): Finding {
		if (!bq2407) {
			if (limit !== undefined && limit < 1500)
				return { status: 'failed', detail: 'ILIM/VSET selects battery-only mode' };

			if (!usbLimit) return { status: 'unverified', detail: 'Unknown ILIM/VSET strap' };

			return {
				status: usbLimit === 100 ? 'unverified' : 'passed',
				detail: `${usbLimit} mA input limit${disabled ? ', charging disabled' : ''}`
			};
		}

		// SLUS810N pp. 12, 19: both pins are tested before Q1 turns on, even in USB500.
		for (const [name, value] of [
			['ISET', iset],
			['ILIM', limit]
		] as const) {
			if (value !== undefined && value < 520 / 1.3)
				return { status: 'failed', detail: `${name} ${value} Ω trips nominal startup short test` };
		}

		if (limit === undefined || iset === undefined)
			return { status: 'unverified', detail: 'Check ILIM/ISET startup short test' };

		return { status: 'passed', detail: 'ILIM/ISET clear nominal startup short test' };
	}

	function programming(): Finding {
		if (limit === Infinity || (!bq2407 && disabled))
			return { status: 'failed', detail: `${label} open or too high, charging disabled` };

		if (limit !== undefined && (bq2407 ? limit < 1100 || limit > 8000 : limit < 1500))
			return { status: 'failed', detail: `${label} ${limit} Ω outside programming range` };

		if (iset === Infinity)
			return {
				status: bq2407 ? 'failed' : 'unverified',
				detail: bq2407 ? 'ISET open, charging disabled' : 'ISET open, only ~1.5 mA'
			};

		if (iset !== undefined && (bq2407 ? iset < 590 || iset > 8900 : iset < 300 || iset > 60_000))
			return { status: 'failed', detail: `ISET ${iset} Ω outside programming range` };

		if (limit === undefined || iset === undefined || volts === undefined)
			return { status: 'unverified', detail: `Check ${label} and ISET programming networks` };

		const ma = (factor: number) => ((1000 * factor) / iset).toFixed(1);
		const detail = `${label} ${limit} Ω, ISET ${iset} Ω: 2.5 V precharge ${ma(bq2407 ? 88 : 60)} mA, fast charge ${ma(bq2407 ? 890 : 300)} mA programmed, CV ${volts} V`;

		if (volts !== 4.2 || (!bq2407 && iset > 30_000))
			return { status: 'unverified', detail: `${detail}; check pack rating and current setting` };

		return { status: 'passed', detail };
	}

	return { startup, programming, limit, volts, maxVolts };
}
