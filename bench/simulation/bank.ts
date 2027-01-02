import { Effect, Schema } from 'effect';
import { byRef, type Footprint } from '../board.ts';

export class SimulationError extends Schema.TaggedError<SimulationError>()('SimulationError', {
	message: Schema.String
}) {}

function microfarads(value: string) {
	const embedded = /^(\d+)u(\d+)$/.exec(value.trim());

	if (embedded) return Number(`${embedded[1]}.${embedded[2]}`);

	const match = /^(\d+(?:\.\d+)?)\s*([uµμn])F?$/i.exec(value.trim());

	if (!match) return;

	const amount = Number(match[1]);

	return match[2]?.toLowerCase() === 'n' ? amount / 1000 : amount;
}

export const bank = Effect.fn('bank')(function* (parts: readonly Footprint[]) {
	const [socket, duplicate] = parts.filter((part) => part.ref === 'J2' && part.isPart);

	if (!socket || duplicate)
		return yield* new SimulationError({ message: 'Expected one populated J2 socket' });

	const net = (pin: string) => socket.pads.find((pad) => pad.number === pin)?.net;
	const rail = net('2');
	const ground = net('3');

	if (
		!rail ||
		!ground ||
		rail === ground ||
		['4', '12', '14', '16', '18', '70', '72', '74'].some((pin) => net(pin) !== rail)
	)
		return yield* new SimulationError({ message: 'Expected M.2 power pins on J2' });

	return yield* bypass(parts, rail, ground);
});

export const bypass = Effect.fn('bypass')(function* (
	parts: readonly Footprint[],
	rail: string,
	ground: string
) {
	const capacitors = [];

	for (const part of parts) {
		if (!part.isPart || !/^C\d+$/.test(part.ref)) continue;

		const nets = part.pads.map((pad) => pad.net).filter(Boolean);

		if (!nets.includes(rail) || !nets.includes(ground)) continue;

		const uF = microfarads(part.value);

		if (nets.length !== 2 || uF === undefined || uF < 0.001 || uF > 1000)
			return yield* new SimulationError({ message: `Unsupported capacitor ${part.ref}` });

		capacitors.push({ ref: part.ref, uF });
	}

	if (!capacitors.length || capacitors.length > 128)
		return yield* new SimulationError({ message: 'Expected 1 to 128 rail capacitors' });

	return capacitors.sort((a, b) => byRef(a.ref, b.ref));
});

// Only numbers cross into SPICE. Never interpolate a board label, model or directive.
export function deck(values: readonly number[], fraction: number, stepNs: number) {
	const branches = values.map(
		(uF, i) => `R${i} rail r${i} 10m
L${i} r${i} c${i} 1n
C${i} c${i} 0 ${uF * fraction * 1e-6}`
	);

	return `M.2 capacitor bank load pulse
Vsrc src 0 3.3
Rfeed src feed 30m
Lfeed feed rail 50n
Iload rail 0 PULSE(0.2 1.7 2u 200n 200n 30u 100u)
${branches.join('\n')}
.options reltol=1e-6
.tran ${stepNs}n 65u 0 ${stepNs}n
.meas tran idle find v(rail) at=1u
.meas tran low min v(rail) from=2u to=32u
.meas tran high max v(rail) from=32.2u to=65u
.meas tran recovered find v(rail) at=65u
.end
`;
}

export const measurements = Schema.decodeUnknownEffect(
	Schema.Struct({
		idle: Schema.Finite,
		low: Schema.Finite,
		high: Schema.Finite,
		recovered: Schema.Finite
	})
);
