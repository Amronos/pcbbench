import type { Footprint } from '../../board.ts';
import { isSamePart, splitRefs } from '../../bom.ts';
import {
	isGround,
	isResistor,
	isTwoTerminal,
	onNet,
	otherNet,
	readOhms,
	supplyNets,
	terminals
} from '../../netlist.ts';
import type { Status } from '../../rubric.ts';
import type { Features, Rp2350Run } from './measure.ts';
import { findCharger, rp2350Pin } from './pins.ts';

type Gate = { status: Status; reason: string; refs: string[] };

type Netlist = {
	footprints: Footprint[];
	pinNet: (pin: string) => string;
	mpnOf: (ref: string) => string;
	isFitted: (ref: string) => boolean;
};

// Load capacitance in pF, from each crystal's datasheet.
const CRYSTAL_LOAD_PF: [mpn: string, pf: number][] = [
	['ABM8-272-T3', 10],
	['ABM8-12.000MHZ-D2Y-T', 18]
];

// Hardware design with RP2350 assumes 3 pF of PCB and pin capacitance; its 15 pF caps give 10.5 pF for a 10 pF crystal.
export const STRAY_PF = 3;
export const LOAD_CAP_TOLERANCE = 0.25;

const fail = (reason: string, refs: string[] = []): Gate => ({ status: 'failed', reason, refs });

const unverified = (reason: string, refs: string[] = []): Gate => ({
	status: 'unverified',
	reason,
	refs
});

const PICOFARADS = new Map([
	['p', 1],
	['n', 1e3],
	['u', 1e6],
	['µ', 1e6]
]);

const parsePicofarads = (value: string) => {
	const [, number, unit = ''] = value.match(/^([\d.]+)\s*([pnuµ])/) ?? [];

	return Number(number) * (PICOFARADS.get(unit) ?? NaN);
};

export function checkCrystal({
	footprints,
	pinNet,
	mpnOf
}: Pick<Netlist, 'footprints' | 'pinNet' | 'mpnOf'>): Gate {
	const [xin, xout] = [pinNet('XIN'), pinNet('XOUT')];

	if (!xin || xin.startsWith('unconnected-') || isGround(xin) || xin === xout)
		return fail(`No independent reference input: XIN (${xin}), XOUT (${xout})`);

	const outNetOf = (footprint: Footprint) =>
		terminals(footprint)
			.map((pad) => pad.net)
			.find((net) => net !== xin && !isGround(net)) ?? '';

	const seriesTo = (net: string) =>
		footprints.find(
			(footprint) =>
				footprint.isPart &&
				isResistor(footprint) &&
				onNet(footprint, xout) &&
				otherNet(footprint, xout) === net
		);

	// Libraries name crystals X, Y or Q, so a part between XIN and XOUT is found by its wiring first.
	const candidates = footprints.filter(
		(footprint) =>
			footprint.isPart &&
			!/^[RC]\d/.test(footprint.ref) &&
			[2, 4].includes(terminals(footprint).length) &&
			onNet(footprint, xin)
	);

	const crystal =
		candidates.find((footprint) => {
			const out = outNetOf(footprint);

			return out === xout || !!seriesTo(out);
		}) ?? candidates.find((footprint) => /^[XY]\d/.test(footprint.ref));

	if (!crystal)
		return footprints.filter((footprint) => onNet(footprint, xin)).length > 1
			? unverified(
					`No 2- or 4-pad crystal on XIN (${xin}); it may use an oscillator or another reference`
				)
			: fail(`Nothing drives XIN (${xin})`);

	const outNet = outNetOf(crystal);
	const series = seriesTo(outNet);

	const mpn = mpnOf(crystal.ref);
	const loadPf = CRYSTAL_LOAD_PF.find(([part]) => isSamePart(mpn, part))?.[1];

	if (!loadPf)
		return unverified(
			`Unknown crystal ${mpn || crystal.value}; add its load capacitance to CRYSTAL_LOAD_PF`,
			[crystal.ref]
		);

	if (!outNet || !xout || isGround(xout) || (outNet !== xout && !series))
		return fail(
			`${crystal.ref} goes from XIN to ${outNet || 'nothing'}, not to XOUT (${xout}) or a resistor from it`,
			[crystal.ref]
		);

	const targetPf = 2 * (loadPf - STRAY_PF);
	const [minPf, maxPf] = [targetPf * (1 - LOAD_CAP_TOLERANCE), targetPf * (1 + LOAD_CAP_TOLERANCE)];

	const unreadable: string[] = [];

	const sides = [xin, outNet].map((net) => {
		const caps = footprints.filter(
			(footprint) =>
				footprint.isPart &&
				isTwoTerminal(footprint, 'C') &&
				onNet(footprint, net) &&
				isGround(otherNet(footprint, net))
		);

		let pf = 0;

		for (const cap of caps) {
			const value = parsePicofarads(cap.value);

			if (Number.isNaN(value)) unreadable.push(`${cap.ref} ${cap.value}`);
			pf += value;
		}

		return { net, caps, pf };
	});

	const refs = [
		crystal.ref,
		...(series ? [series.ref] : []),
		...sides.flatMap((side) => side.caps.map((cap) => cap.ref))
	];

	const inRange = sides.every(({ pf }) => pf >= minPf && pf <= maxPf);

	const described = sides
		.map((side) =>
			side.caps.length
				? `${side.net}: ${side.caps.map((cap) => `${cap.ref} ${cap.value}`).join(' + ')}`
				: `${side.net}: no cap to GND`
		)
		.join('; ');

	return {
		status: inRange ? 'passed' : 'unverified',
		reason:
			`${crystal.ref} ${mpn} (CL ${loadPf} pF) between XIN and XOUT${series ? ` via ${series.ref} ${series.value}` : ''}; ` +
			`load caps ${described}; target ${minPf}–${maxPf} pF per side assuming ${STRAY_PF} pF stray` +
			(unreadable.length ? `; can't read ${unreadable.join(', ')}` : ''),
		refs
	};
}

function checkButtons({ footprints, pinNet, isFitted }: Netlist): Gate {
	const switches = footprints.filter(
		(footprint) =>
			/^(SW|S|K|BTN|BOOT|RST|RESET)\d/.test(footprint.ref) &&
			footprint.isPart &&
			isFitted(footprint.ref)
	);

	if (!switches.length)
		return unverified('No fitted switch with an SW, S, K, BTN, BOOT, RST or RESET reference');

	const resistorsOn = (net: string) =>
		footprints.filter(
			(part) =>
				part.isPart &&
				isFitted(part.ref) &&
				isResistor(part) &&
				onNet(part, net) &&
				(readOhms(part.value) ?? Infinity) <= 1000
		);

	// At most one resistor in the path, on either side of the switch.
	function switchToGround(net: string, allowResistor: boolean) {
		for (const button of switches) {
			if (!onNet(button, net)) continue;

			const others = terminals(button)
				.map((pad) => pad.net)
				.filter((other) => other !== net);

			if (others.some(isGround)) return [button.ref];

			if (!allowResistor) continue;

			for (const other of others) {
				const resistor = resistorsOn(other).find((r) => isGround(otherNet(r, other)));

				if (resistor) return [button.ref, resistor.ref];
			}
		}
	}

	function pressedToGround(net: string) {
		const direct = switchToGround(net, true);

		if (direct) return direct;

		for (const resistor of resistorsOn(net)) {
			const path = switchToGround(otherNet(resistor, net), false);

			if (path) return [resistor.ref, ...path];
		}
	}

	const results = ['QSPI_SS', 'RUN'].map((pin) => {
		const net = pinNet(pin);

		return { pin, net, path: pressedToGround(net) };
	});

	return {
		status: results.every((result) => result.path) ? 'passed' : 'failed',
		reason: results
			.map(({ pin, net, path }) =>
				path
					? `${pin} (${net}) → ${path.join(' → ')} → GND`
					: `no fitted switch pulls ${pin} (${net}) to GND`
			)
			.join('; '),
		refs: results.flatMap((result) => result.path ?? [])
	};
}

function checkPowerPath(
	{ footprints, pinNet, mpnOf }: Netlist,
	charger: Footprint | undefined,
	rp2350: Footprint
): Gate {
	if (!charger) return unverified('No known power-path charger in the BOM');
	const mpn = mpnOf(charger.ref);
	const pins = findCharger(mpn)?.pins;

	if (!pins)
		return unverified(`No pin table for charger ${mpn}; add it to CHARGERS`, [charger.ref]);

	const pinOf = (number: string) => charger.pads.find((pad) => pad.number === number)?.net ?? '';
	const [input, system, battery] = [pinOf(pins.input), pinOf(pins.system), pinOf(pins.battery)];

	const joined = (start: string) => supplyNets(footprints, [start]);

	const touches = (footprint: Footprint, nets: Set<string>) =>
		footprint.pads.some((pad) => nets.has(pad.net));

	const inputNets = joined(input);

	const usb = footprints.find(
		(footprint) =>
			/^J\d/.test(footprint.ref) &&
			footprint.pads.some(
				(pad) =>
					(/VBUS/i.test(pad.pinFunction) || /^[AB][49]$/.test(pad.number)) && inputNets.has(pad.net)
			)
	);

	const pinCount = (footprint: Footprint) =>
		new Set(
			terminals(footprint)
				.filter((pad) => /^\d+$/.test(pad.number))
				.map((pad) => pad.number)
		).size;

	const batteryNets = joined(battery);

	const batteryConnector = footprints.find(
		(footprint) =>
			/^J\d/.test(footprint.ref) &&
			[2, 3].includes(pinCount(footprint)) &&
			touches(footprint, batteryNets)
	);

	const rail = pinNet('IOVDD');

	const onRail = footprints.filter(
		(footprint) =>
			/^U\d/.test(footprint.ref) &&
			footprint !== rp2350 &&
			footprint !== charger &&
			onNet(footprint, rail)
	);

	const systemNets = joined(system);
	const regulator = onRail.find((footprint) => touches(footprint, systemNets));

	const findings = [
		usb
			? `${charger.ref} IN (${input}) is on ${usb.ref} VBUS`
			: `${charger.ref} IN (${input}) doesn't reach USB VBUS`,
		batteryConnector
			? `BAT (${battery}) goes to ${batteryConnector.ref}`
			: `BAT (${battery}) reaches no battery connector`,
		regulator
			? `${regulator.ref} ${mpnOf(regulator.ref)} makes ${rail} from OUT (${system})`
			: `nothing on ${rail} (${onRail.map((footprint) => footprint.ref).join(', ') || 'no ICs'}) takes its input from OUT (${system})`
	];

	return {
		status: usb && batteryConnector && regulator ? 'passed' : 'failed',
		reason: `${charger.ref} ${mpn}: ${findings.join('; ')}`,
		refs: [charger.ref, usb?.ref, batteryConnector?.ref, regulator?.ref].filter(
			(ref) => ref !== undefined
		)
	};
}

export function checkGates(run: Rp2350Run, features: Features) {
	const rp2350 = run.rp2350s[0];

	if (!rp2350) {
		const missing = unverified('No known RP2350 part in the BOM');

		return { crystal: missing, buttons: missing, powerPath: missing };
	}

	const pinNet = (pin: string) =>
		rp2350.pads.find((pad) => rp2350Pin(rp2350, pad) === pin)?.net ?? '';

	const lineOf = (ref: string) => run.bom.lines.find((line) => splitRefs(line.refs).includes(ref));

	const netlist: Netlist = {
		footprints: run.footprints,
		pinNet,
		mpnOf: (ref) => lineOf(ref)?.mpn ?? '',
		isFitted: (ref) => !!lineOf(ref)?.fitted
	};

	return {
		crystal: checkCrystal(netlist),
		buttons: checkButtons(netlist),
		powerPath: checkPowerPath(
			netlist,
			run.byReference.get(features.chargerWithPowerPath.refs[0] ?? ''),
			rp2350
		)
	};
}
