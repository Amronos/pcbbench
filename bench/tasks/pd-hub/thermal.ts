import { powerPath as traceRail, RISE_ZERO_C } from '../../audit.ts';
import type { Board } from '../../board.ts';
import { powerTraces } from '../../checks.ts';
import { isResistor } from '../../netlist.ts';
import { type Check, type Status, worst } from '../../rubric.ts';
import type { powerPath } from './power.ts';

const amps = 5;

export function thermal(board: Board, path: ReturnType<typeof powerPath>, fault?: string): Check {
	const check = {
		label: `PD copper and shunt screen at ${amps} A`,
		points: 3
	} as const;

	if (!path || fault)
		return {
			...check,
			share: 0,
			status: fault ? 'failed' : 'unverified',
			detail: fault ?? 'Could not trace the switched power path.'
		};

	const traces = path.legs.map(({ rail, start, end }) => {
		// Restrict the thermal model to this rail. Otherwise it can cross a FET or inductor.
		const footprints = board.footprints.flatMap((part) => {
			const pads = part.pads.filter((pad) => pad.net === rail);

			return pads.length ? [{ ...part, pads }] : [];
		});

		const from = start.pads.filter((pad) => pad.net === rail);

		return { path: rail, hottest: traceRail({ ...board, footprints }, amps, from, end) };
	});

	const copper = powerTraces('PD', amps, traces);

	const viaDetail = path.redundant
		? 'The path survives the loss of any one via'
		: 'Losing one via can break the path';

	const details = [copper.detail, viaDetail];

	const statuses = traces.map(({ hottest }): Status => {
		if (!hottest) return 'unverified';

		return hottest.riseC >= RISE_ZERO_C ? 'failed' : 'passed';
	});

	for (const { end } of path.legs) {
		if (!isResistor(end)) continue;
		const milliohms = parseFloat(end.value);
		const lossW = (amps ** 2 * milliohms) / 1000;

		// The PA1206 rating appears in fab/bom.csv, not the footprint value.
		const watts = end.value.match(/([\d.]+)\s*W\b/i)?.[1];
		const ratingW = Number(watts ?? (end.mpn === 'PA1206FRE470R005L' ? 1 : 0));

		statuses.push(!ratingW ? 'unverified' : lossW > ratingW ? 'failed' : 'passed');
		const rating = ratingW ? `rated for ${ratingW} W` : 'rating unknown';
		details.push(`${end.ref} dissipates ${lossW} W, ${rating}`);
	}

	const status = worst(statuses);

	return {
		...check,
		status,
		share: status === 'passed' ? copper.share * (path.redundant ? 1 : 2 / 3) : 0,
		detail: details.join('. ')
	};
}
