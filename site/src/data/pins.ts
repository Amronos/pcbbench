import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
	distance,
	isGround,
	isTwoTerminal,
	parseFootprints,
	rp2350Pin,
	terminals,
	type Point
} from '@pcbbench/bench/placement';
import { z } from 'astro/zod';
import type { Run } from './runs';

const xy = ({ x, y }: Point) => ({ x, y });

const outline = (pad: { outline: Point[] }) =>
	`M${pad.outline.map(({ x, y }) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ')}Z`;

export async function pinMap(run: Run) {
	const dir = resolve('../runs', run.id);
	const info = await readFile(resolve(dir, 'info.json'), 'utf8');
	const { board } = z.object({ board: z.string() }).parse(JSON.parse(info));
	const parts = parseFootprints(await readFile(resolve(dir, 'output', board), 'utf8'));
	const mcus = parts.filter((part) => part.value === 'RP2350A');
	const { pins, maxMm } = run.metrics.design.decoupling;

	if (mcus.length !== 1 || !pins.length) return null;

	const [mcu] = mcus;

	const rows = pins.map((pin) => {
		const pads = mcu.pads.filter((pad) => pad.number === pin.pad);
		const [pad] = pads;

		if (pads.length !== 1 || pad.net !== pin.net || rp2350Pin(pad) !== pin.pin) return null;

		const source = { ...pin, ...xy(pad), outside: pin.mm === null || pin.mm > maxMm };

		if (!pin.capacitor && pin.mm === null) return { ...source, target: null };

		const caps = parts.filter((part) => part.ref === pin.capacitor);
		const [cap] = caps;

		if (caps.length !== 1 || !isTwoTerminal(cap, 'C')) return null;

		const ends = terminals(cap).sort((a, b) => distance(a, pad) - distance(b, pad));
		const supply = ends.find((end) => end.net === pin.net);
		const [nearest] = ends;

		// The published check uses either terminal, rounded to hundredths, even if ground is closer.
		if (
			!supply ||
			!ends.some((end) => isGround(end.net)) ||
			Math.round(distance(nearest, pad) * 100) / 100 !== pin.mm
		)
			return null;

		return {
			...source,
			target: {
				...xy(nearest),
				number: nearest.number,
				net: nearest.net,
				side: cap.side,
				value: cap.value,
				pads: ends.map(outline).join(''),
				supplyMm: distance(supply, pad),
				supplyPad: supply.number
			}
		};
	});

	const located = rows.filter((row) => row !== null);

	if (located.length !== pins.length) return null;

	const points = [...mcu.pads, ...located.flatMap((row) => row.target ?? [])];
	const xs = points.map(({ x }) => x);
	const ys = points.map(({ y }) => y);
	const left = Math.min(...xs) - 1.5;
	const top = Math.min(...ys) - 1.5;
	const width = Math.max(...xs) + 1.5 - left;
	const height = Math.max(...ys) + 1.5 - top;

	const context = parts
		.flatMap(terminals)
		.filter(
			({ x, y }) => x >= left - 1 && x <= left + width + 1 && y >= top - 1 && y <= top + height + 1
		);

	return {
		viewBox: `${left} ${top} ${width} ${height}`,
		context: context.map(outline).join(''),
		mcu: mcu.ref,
		side: mcu.side,
		maxMm,
		pins: located.sort((a, b) => (b.mm ?? Infinity) - (a.mm ?? Infinity))
	};
}

export type PinMap = NonNullable<Awaited<ReturnType<typeof pinMap>>>;
