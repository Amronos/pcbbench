import type { Board, Footprint } from '../../board.ts';
import {
	isGround,
	isResistor,
	isTwoTerminal,
	onNet,
	otherNet,
	readOhms,
	terminals
} from '../../netlist.ts';
import type { CircuitRefs, Finding } from './circuit.ts';
import { findCharger, rp2350Pin } from './pins.ts';

const regulators = [
	{
		model: /^TPS63001DRC/i,
		vin: '5',
		en: '6',
		vout: '1',
		ground: ['3', '9', '11'],
		switches: ['4', '2'],
		fb: '10',
		vina: '8',
		fixedVolts: 3.3
	},
	{
		model: /^TPS63060DSC/i,
		vin: '2',
		en: '3',
		vout: '9',
		ground: ['7', '11'],
		switches: ['1', '10'],
		fb: '8',
		vaux: '6'
	},
	{
		model: /^TPS631000DRL/i,
		vin: '4',
		en: '5',
		vout: '1',
		ground: ['7'],
		switches: ['3', '2'],
		fb: '8'
	},
	{
		model: /^TPS63802DLA/i,
		vin: '10',
		en: '1',
		vout: '6',
		ground: ['3', '8'],
		switches: ['9', '7'],
		fb: '4'
	}
] as const;

const pin = (part: Footprint, number: string) =>
	part.pads.find((p) => p.number === number)?.net ?? '';

const open = (net: string) => !net || net.startsWith('unconnected-');
const fail = (detail: string): Finding => ({ status: 'failed', detail });
const unknown = (detail: string): Finding => ({ status: 'unverified', detail });

export function regulator(board: Board, refs: CircuitRefs): Finding & { volts?: number } {
	const parts = board.footprints.filter((p) => p.isPart);
	const rp = parts.find((p) => p.ref === refs.rp2350);
	const io = rp?.pads.find((p) => rp2350Pin(rp, p) === 'IOVDD')?.net;

	if (!io || open(io)) return unknown('No RP2350 IOVDD rail');

	const candidates = parts.flatMap((part) => {
		const pins = regulators.find(({ model }) => model.test(part.mpn));

		return pins ? [{ part, pins, output: pin(part, pins.vout) }] : [];
	});

	const [first, second] = candidates;

	if (first && !second && open(first.output)) return fail(`${first.part.ref} VOUT disconnected`);

	const [source, extra] = candidates.filter(({ output }) => output === io);

	if (!source || extra) return unknown(`Cannot identify one known regulator feeding ${io}`);

	const { part, pins: config } = source;
	const net = (number: string) => pin(part, number);
	const vin = net(config.vin);
	const en = net(config.en);
	const fb = net(config.fb);
	const ground = net(config.ground[0]);
	const label = `${part.ref} ${part.mpn}`;
	const signals = [vin, io, en, fb];

	if (signals.some((n) => open(n) || isGround(n)) || vin === io || en === io)
		return fail(`${label} cannot start: VIN=${vin}, EN=${en}, VOUT=${io}, FB=${fb}`);

	const charger = parts.find((p) => p.ref === refs.charger);
	const path = findCharger(charger?.mpn ?? '');

	if (charger && path) {
		const vbus = pin(charger, path.pins.input);
		const bat = pin(charger, path.pins.battery);

		for (const [name, rail] of [
			['VIN', vin],
			['EN', en]
		] as const) {
			if (rail === vbus)
				return {
					...fail(`${label} ${name} on ${rail} prevents battery-only startup`),
					impact: 'major'
				};

			if (rail === bat)
				return {
					...fail(`${label} ${name} on ${rail} prevents USB-only startup`),
					impact: 'major'
				};
		}
	}

	const returns = config.ground.map(net);

	if (returns.some((n) => open(n) || signals.includes(n)))
		return fail(`${label} missing or shorted ground`);

	if (!isGround(ground) || returns.some((n) => n !== ground))
		return unknown(`${label} check ground returns`);

	const a = net(config.switches[0]);
	const b = net(config.switches[1]);

	if (a === b || [a, b].some((n) => open(n) || isGround(n) || signals.includes(n)))
		return fail(`${label} invalid switch nodes ${a}, ${b}`);

	const across = (p: Footprint, from: string, to: string) =>
		onNet(p, from) && otherNet(p, from) === to;

	if (!parts.some((p) => /^L\d/.test(p.ref) && terminals(p).length === 2 && across(p, a, b)))
		return fail(`${label} missing inductor between ${a} and ${b}`);

	const resistors = parts.filter(isResistor);
	const pulls = (n: string) => resistors.filter((p) => onNet(p, n));

	function fromInput(n: string, limit: number): boolean {
		if (n === vin) return true;

		const [r, more] = pulls(n);

		return !!r && !more && across(r, n, vin) && (readOhms(r.value) ?? Infinity) <= limit;
	}

	if ('vina' in config) {
		const bias = net(config.vina);

		if (open(bias) || isGround(bias) || bias === io) return fail(`${label} VINA on ${bias}`);

		if (!fromInput(bias, 100)) return unknown(`${label} check VINA feed on ${bias}`);
	} else if ('vaux' in config) {
		const aux = net(config.vaux);

		if (open(aux) || isGround(aux) || [vin, io, fb].includes(aux))
			return fail(`${label} VAUX on ${aux}`);

		if (!parts.some((p) => isTwoTerminal(p, 'C') && across(p, aux, ground)))
			return fail(`${label} missing VAUX bypass`);
	}

	let volts: number;

	if ('fixedVolts' in config) {
		volts = config.fixedVolts;

		if (fb !== io) return fail(`${label} fixed ${volts} V sense ${fb} not on ${io}`);
	} else {
		// All three adjustable families use a nominal 500 mV feedback reference.
		if ([vin, en, io].includes(fb)) return fail(`${label} FB tied to ${fb}`);

		const divider = pulls(fb);

		if (divider.length < 2) return fail(`${label} incomplete FB divider on ${fb}`);

		const top = divider.find((r) => across(r, fb, io));
		const bottom = divider.find((r) => across(r, fb, ground));

		if (!top || !bottom || divider.length !== 2)
			return unknown(`${label} check FB network on ${fb}`);

		const upper = readOhms(top.value);
		const lower = readOhms(bottom.value);

		if (upper === 0 || lower === 0) return fail(`${label} shorted FB divider`);

		if (!upper || !lower) return unknown(`${label} unreadable ${top.ref}/${bottom.ref} divider`);

		volts = 0.5 * (1 + upper / lower);

		const setting = `${label} ${top.ref}/${bottom.ref} sets ${volts.toFixed(3)} V on ${io}`;

		if (volts >= 4) return { ...fail(setting), impact: 'catastrophic' };

		if (volts < 1.8) return fail(setting);

		if (volts < 3 || volts > 3.6) return unknown(`${setting}, check load ratings`);
	}

	if (!charger || !path || pin(charger, path.pins.system) !== vin)
		return unknown(`${label} cannot trace VIN ${vin} to charger SYS`);

	if (!fromInput(en, 100_000)) {
		const [pull, more] = pulls(en);

		if (pull && !more && across(pull, en, ground))
			return fail(`${label} EN pulled low by ${pull.ref}`);

		if (pull && !more && across(pull, en, pin(charger, path.pins.input)))
			return { ...fail(`${label} EN loses bias on USB removal`), impact: 'major' };

		if (pull && !more && across(pull, en, pin(charger, path.pins.battery)))
			return unknown(`${label} EN depends on BAT with the cell disconnected`);

		return unknown(`${label} check EN drive on ${en}`);
	}

	return {
		status: 'passed',
		volts,
		detail: `${label} VIN ${vin}, EN ${en}, ${volts.toFixed(3)} V on ${io}`
	};
}
