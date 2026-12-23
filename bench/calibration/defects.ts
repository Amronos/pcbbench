import { Effect } from 'effect';
import type { Board, Footprint, Pad, Point } from '../board.ts';
import { boundingBox, distance, isInside } from '../geometry.ts';
import { isGround, isTwoTerminal, onNet, otherNet, terminals } from '../netlist.ts';
import { rp2350Pin } from '../tasks/rp2350-devboard/pins.ts';
import type { DrcSummary } from './drc.ts';
import { evaluate, type Evaluation } from './evaluate.ts';
import type { Reference } from './references.ts';

type Variant = { board: Board; reference: Reference };

type Transform = (variant: Variant) => Variant;

// What a defect should do to its check: lower a rubric share, fail a fatal check, or, for a control, leave it
// unchanged. A measurement shows whether the evaluator still sees a defect whose check the board already fails.
type Defect = {
	id: string;
	description: string;
	check: string;
	expect: 'lower' | 'fail' | 'unchanged';
	measure?: (evaluation: Evaluation) => number | null;
	apply: Transform;
};

// Edits the board file itself, for defects only KiCad's DRC can see. The parsed board helps place them.
type TextDefect = Omit<Defect, 'apply' | 'measure'> & {
	edit: (pcb: string, board: Board) => string;
};

const center = (points: Point[]) => {
	const [topLeft, , bottomRight] = boundingBox(points);

	return { x: (topLeft!.x + bottomRight!.x) / 2, y: (topLeft!.y + bottomRight!.y) / 2 };
};

const moved = (footprint: Footprint, dx: number, dy: number): Footprint => {
	const shift = <T extends Point>(point: T): T => ({ ...point, x: point.x + dx, y: point.y + dy });

	return {
		...footprint,
		x: footprint.x + dx,
		y: footprint.y + dy,
		pads: footprint.pads.map((pad) => ({ ...shift(pad), outline: pad.outline.map(shift) })),
		courtyard: footprint.courtyard.map(shift)
	};
};

// Board parts are the same objects as its footprints, so a part follows its footprint through a change or removal.
const mapFootprints = (
	variant: Variant,
	change: (footprint: Footprint) => Footprint | undefined
): Variant => {
	const changed = new Map(
		variant.board.footprints.map((footprint) => [footprint, change(footprint)])
	);

	return {
		...variant,
		board: {
			...variant.board,
			footprints: [...changed.values()].filter((footprint) => footprint !== undefined),
			parts: variant.board.parts.flatMap((part) => changed.get(part) ?? [])
		}
	};
};

const replaceFootprint = (
	variant: Variant,
	ref: string,
	change: (footprint: Footprint) => Footprint
) => mapFootprints(variant, (footprint) => (footprint.ref === ref ? change(footprint) : footprint));

const footprint = ({ board }: Variant, ref: string) => {
	const found = board.footprints.find((candidate) => candidate.ref === ref);

	if (!found) throw new Error(`No ${ref} on the board`);

	return found;
};

// KiCad libraries name RP2350 pins with every alternate function (USB_DP/UART1_TX/I2C0_SDA/SIO) or a note
// (RUN(RESET#)) and mark active-low pins with a trailing n (QSPI_SSn). rp2350Pin reads only the plain name.
const plainPinName = (name: string) =>
	name
		.split('/')[0]!
		.replace(/\(.*\)$/, '')
		.replace(/^QSPI_SSn$/, 'QSPI_SS');

type Role = keyof Reference['roles'];

// Gives a role's part the first free reference with the prefix the evaluator expects, unless it already has one.
const renameRole =
	(role: Role, prefix: string, accepted: RegExp): Transform =>
	(variant) => {
		const ref = variant.reference.roles[role];

		if (!ref || accepted.test(ref)) return variant;
		const taken = new Set(variant.board.footprints.map((part) => part.ref));
		let number = 1;

		while (taken.has(`${prefix}${number}`)) number++;
		const renamed = `${prefix}${number}`;

		return {
			board: replaceFootprint(variant, ref, (part) => ({ ...part, ref: renamed })).board,
			reference: {
				...variant.reference,
				roles: { ...variant.reference.roles, [role]: renamed },
				mpns: Object.fromEntries(
					Object.entries(variant.reference.mpns).map(([key, mpn]) => [
						key === ref ? renamed : key,
						mpn
					])
				)
			}
		};
	};

const SWITCH_REF = /^(SW|S|K|BTN)\d/;

// Counterfactual evaluator fixes. They change how a published board is named, never its copper, so the
// subsystems behind a naming false positive can still be measured.
const ADAPTERS: ReadonlyArray<{ id: string; description: string; apply: Transform }> = [
	{
		id: 'plain-pin-names',
		description: 'RP2350 pin functions cut to the first name, as rp2350Pin would need to read them',
		apply: (variant) =>
			replaceFootprint(variant, variant.reference.roles.rp2350, (rp2350) => ({
				...rp2350,
				pads: rp2350.pads.map((pad) => ({ ...pad, pinFunction: plainPinName(pad.pinFunction) }))
			}))
	},
	{
		id: 'crystal-as-y',
		description: 'Crystal renamed to a Y reference, the only prefix checkCrystal accepts',
		apply: renameRole('crystal', 'Y', /^Y\d/)
	},
	{
		id: 'buttons-as-sw',
		description: 'BOOTSEL and RUN buttons renamed to SW references, which checkButtons requires',
		apply: (variant) =>
			renameRole('runButton', 'SW', SWITCH_REF)(renameRole('bootButton', 'SW', SWITCH_REF)(variant))
	}
];

const powerPins = (rp2350: Footprint) =>
	rp2350.pads.filter((pad) =>
		/^(IOVDD|DVDD|QSPI_IOVDD|USB_OTP_VDD|ADC_AVDD|VREG_VIN|VREG_AVDD)$/.test(rp2350Pin(pad))
	);

const decouplingCaps = (board: Board, net: string) =>
	board.footprints.filter(
		(part) => isTwoTerminal(part, 'C') && onNet(part, net) && isGround(otherNet(part, net))
	);

const exposedPad = (rp2350: Footprint) => {
	const middle = center(terminals(rp2350));

	return rp2350.pads.find((pad) => pad.type === 'smd' && isInside(middle, pad.outline));
};

const SYNTHETIC_TVS_MPN = 'SMF5.0A';

const tvs = (ref: string, cathode: string, anode: string, at: Point): Footprint => {
	const pad = (number: string, net: string, dx: number): Pad => ({
		number,
		type: 'smd',
		net,
		pinFunction: '',
		layers: ['F.Cu'],
		outline: boundingBox([
			{ x: at.x + dx - 0.4, y: at.y - 0.5 },
			{ x: at.x + dx + 0.4, y: at.y + 0.5 }
		]),
		x: at.x + dx,
		y: at.y
	});

	return {
		ref,
		value: SYNTHETIC_TVS_MPN,
		mpn: SYNTHETIC_TVS_MPN,
		side: 'top',
		x: at.x,
		y: at.y,
		rotation: 0,
		smd: true,
		isPart: true,
		hasModel: false,
		pads: [pad('1', cathode, -1), pad('2', anode, 1)],
		courtyard: [],
		zones: [],
		silkscreen: []
	};
};

const addTvs =
	(cathodeOnGround: boolean): Transform =>
	(variant) => {
		const usb = footprint(variant, variant.reference.roles.usb);
		const vbus = usb.pads.find((pad) => /VBUS/i.test(pad.net))?.net ?? 'VBUS';
		const ground = usb.pads.find((pad) => isGround(pad.net))?.net ?? 'GND';

		const diode = tvs(
			'D901',
			cathodeOnGround ? ground : vbus,
			cathodeOnGround ? vbus : ground,
			usb
		);

		return {
			...variant,
			board: {
				...variant.board,
				footprints: [...variant.board.footprints, diode],
				parts: [...variant.board.parts, diode]
			}
		};
	};

export const DEFECTS: ReadonlyArray<Defect> = [
	{
		id: 'decoupling-cap-moved',
		description:
			'The nearest capacitor of the power pin with the furthest second capacitor moved 4 mm away from the RP2350',
		check: 'RP2350 power pins decoupled',
		expect: 'lower',
		apply: (variant) => {
			const rp2350 = footprint(variant, variant.reference.roles.rp2350);

			// Moving a pin's only nearby capacitor removes its decoupling; moving one of several doesn't.
			const [choice] = powerPins(rp2350)
				.flatMap((pin) => {
					const [nearest, backup] = decouplingCaps(variant.board, pin.net)
						.map((part) => ({
							part,
							mm: Math.min(...terminals(part).map((pad) => distance(pad, pin)))
						}))
						.sort((a, b) => a.mm - b.mm);

					return nearest
						? [{ nearest: nearest.part, nearestMm: nearest.mm, backupMm: backup?.mm ?? Infinity }]
						: [];
				})
				.sort((a, b) => b.backupMm - a.backupMm || a.nearestMm - b.nearestMm);

			if (!choice) throw new Error('No decoupling capacitor on any power pin');
			const { nearest } = choice;
			const away = { x: nearest.x - rp2350.x, y: nearest.y - rp2350.y };
			const length = Math.hypot(away.x, away.y) || 1;

			return replaceFootprint(variant, nearest.ref, (part) =>
				moved(part, (4 * away.x) / length, (4 * away.y) / length)
			);
		}
	},
	{
		id: 'thermal-vias-halved',
		description: 'Half of the vias in the RP2350 exposed pad removed',
		check: 'Exposed pads with enough vias',
		expect: 'lower',
		apply: (variant) => {
			const rp2350 = footprint(variant, variant.reference.roles.rp2350);
			const pad = exposedPad(rp2350);

			if (!pad) throw new Error('No exposed pad');
			const inPad = (point: Point) => isInside(point, pad.outline);

			const holes = rp2350.pads.filter(
				(other) => other.type === 'thru_hole' && other.net === pad.net && inPad(other)
			);

			const vias = variant.board.copper.vias.filter((via) => via.net === pad.net && inPad(via));

			const removed = new Set<object>(
				[...holes, ...vias].slice(0, Math.ceil((holes.length + vias.length) / 2))
			);

			const withoutHoles = replaceFootprint(variant, rp2350.ref, (part) => ({
				...part,
				pads: part.pads.filter((other) => !removed.has(other))
			}));

			return {
				...withoutHoles,
				board: {
					...withoutHoles.board,
					copper: {
						...withoutHoles.board.copper,
						vias: withoutHoles.board.copper.vias.filter((via) => !removed.has(via))
					}
				}
			};
		}
	},
	{
		id: 'usb-return-plane-removed',
		description: 'Ground pours removed from every layer except the one carrying the USB traces',
		check: 'USB, QSPI and microSD return paths',
		expect: 'lower',
		measure: (evaluation) => evaluation.measured.groundedShare.usb ?? null,
		apply: (variant) => {
			const usb = footprint(variant, variant.reference.roles.usb);

			const usbNets = new Set(
				usb.pads.filter((pad) => /D[+-]|DP|DM/i.test(pad.net)).map((pad) => pad.net)
			);

			const usbLayers = new Set(
				variant.board.copper.tracks
					.filter((track) => usbNets.has(track.net))
					.map((track) => track.layer)
			);

			return {
				...variant,
				board: {
					...variant.board,
					copper: {
						...variant.board.copper,
						zones: variant.board.copper.zones.map((zone) =>
							isGround(zone.net)
								? { ...zone, fills: zone.fills.filter((fill) => usbLayers.has(fill.layer)) }
								: zone
						)
					}
				}
			};
		}
	},
	{
		id: 'usb-stub-30mm',
		description: 'A 30 mm out-and-back stub added to the connector side of D+',
		check: 'Direct USB, QSPI and crystal routes',
		expect: 'lower',
		apply: (variant) => {
			const usb = footprint(variant, variant.reference.roles.usb);
			const plus = usb.pads.find((pad) => /D\+|DP/i.test(pad.net))?.net;
			const track = variant.board.copper.tracks.find((candidate) => candidate.net === plus);

			if (!track) throw new Error('No D+ track at the connector');
			const tip = { x: track.end.x + 15, y: track.end.y };

			const stub = [
				{ ...track, start: track.end, mid: null, end: tip },
				{ ...track, start: tip, mid: null, end: track.end }
			];

			return {
				...variant,
				board: {
					...variant.board,
					copper: { ...variant.board.copper, tracks: [...variant.board.copper.tracks, ...stub] }
				}
			};
		}
	},
	{
		id: 'usb-connector-inset',
		description: 'USB connector moved 3 mm in from the board edge',
		check: 'USB-C, microSD, Qwiic and battery connectors',
		expect: 'lower',
		apply: (variant) => {
			const usb = footprint(variant, variant.reference.roles.usb);
			const middle = center(variant.board.edges.flat());
			const inward = { x: middle.x - usb.x, y: middle.y - usb.y };
			const dominant = Math.abs(inward.x) > Math.abs(inward.y);

			return replaceFootprint(variant, usb.ref, (part) =>
				moved(part, dominant ? 3 * Math.sign(inward.x) : 0, dominant ? 0 : 3 * Math.sign(inward.y))
			);
		}
	},
	{
		id: 'silkscreen-shrunk',
		description: 'Every silkscreen text set to 0.6 mm',
		check: 'Silkscreen text',
		expect: 'lower',
		apply: (variant) => {
			const shrink = (texts: Board['silkscreen']) =>
				texts.map((text) => ({ ...text, height: 0.6 }));

			const shrunk = mapFootprints(variant, (part) => ({
				...part,
				silkscreen: shrink(part.silkscreen)
			}));

			return {
				...shrunk,
				board: { ...shrunk.board, silkscreen: shrink(variant.board.silkscreen) }
			};
		}
	},
	{
		id: 'crystal-load-caps-47p',
		description: 'Both crystal load capacitors changed to 47 pF',
		check: 'Crystal and load capacitors',
		expect: 'fail',
		apply: (variant) => {
			const crystal = footprint(variant, variant.reference.roles.crystal);

			const nets = new Set(
				terminals(crystal)
					.map((pad) => pad.net)
					.filter((net) => !isGround(net))
			);

			return mapFootprints(variant, (part) =>
				isTwoTerminal(part, 'C') &&
				[...nets].some((net) => onNet(part, net) && isGround(otherNet(part, net)))
					? { ...part, value: '47p' }
					: part
			);
		}
	},
	{
		id: 'boot-button-removed',
		description: 'BOOTSEL button removed',
		check: 'BOOTSEL and RUN buttons',
		expect: 'fail',
		apply: (variant) =>
			mapFootprints(variant, (part) =>
				part.ref === variant.reference.roles.bootButton ? undefined : part
			)
	},
	{
		id: 'tvs-reversed',
		description: `A unidirectional ${SYNTHETIC_TVS_MPN} TVS added with its cathode on ground and anode on VBUS`,
		check: 'Protection diodes face the right way',
		expect: 'fail',
		apply: addTvs(true)
	},
	{
		id: 'tvs-correct',
		description: `The same ${SYNTHETIC_TVS_MPN} TVS added the right way round, as a control`,
		check: 'Protection diodes face the right way',
		expect: 'unchanged',
		apply: addTvs(false)
	}
];

type Outcome = 'detected' | 'missed' | 'masked' | 'held' | 'false alarm';

// A defect is masked when the board already scores 0 on its check, so the score can't fall.
export const outcome = (expect: Defect['expect'], before: number, after: number): Outcome => {
	if (expect === 'unchanged') return before === after ? 'held' : 'false alarm';

	if (before === 0) return 'masked';

	return after < before ? 'detected' : 'missed';
};

// A rubric check's share, or 0 for a fatal check that fails and 1 otherwise, since only a proven failure scores 0.
const valueOf = (evaluation: Evaluation, check: string) => {
	const scored = Object.entries(evaluation.checks).find(([label]) => label.startsWith(check))?.[1];
	const fatal = evaluation.fatal[check];

	if (scored) return scored.share;

	if (fatal) return fatal.status === 'failed' ? 0 : 1;

	throw new Error(`No check ${check}`);
};

// The published board with every adapter applied, and the adapters that changed it.
export const adapt = (published: Variant) =>
	ADAPTERS.reduce<{ adapters: string[]; adapted: Variant }>(
		({ adapters, adapted }, adapter) => {
			const next = adapter.apply(adapted);

			const changed =
				next.reference !== adapted.reference ||
				JSON.stringify(next.board) !== JSON.stringify(adapted.board);

			return { adapters: changed ? [...adapters, adapter.id] : adapters, adapted: next };
		},
		{ adapters: [], adapted: published }
	);

export const injectDefects = Effect.fn('injectDefects')(function* (
	adapted: Variant,
	drc: DrcSummary
) {
	const before = yield* evaluate(adapted.board, adapted.reference, drc);

	const defects = yield* Effect.forEach(DEFECTS, (defect) => {
		const broken = defect.apply(adapted);

		return evaluate(broken.board, broken.reference, drc).pipe(
			Effect.map((after) => {
				const [was, is] = [valueOf(before, defect.check), valueOf(after, defect.check)];

				return {
					id: defect.id,
					description: defect.description,
					check: defect.check,
					before: was,
					after: is,
					outcome: outcome(defect.expect, was, is),
					...(defect.measure && {
						measured: { before: defect.measure(before), after: defect.measure(after) }
					})
				};
			})
		);
	});

	return { before, defects };
});

// One segment on a matching net, edited in the board file so KiCad's DRC sees the defect.
const editSegment = (pcb: string, net: RegExp, edit: (segment: string) => string) => {
	const segments = pcb.matchAll(
		/\(segment\s+\(start [^)]*\)\s+\(end [^)]*\)\s+\(width [\d.]+\)\s+\(layer "[^"]+"\)\s+\(net "([^"]*)"\)/g
	);

	const target = [...segments].find(([, name]) => net.test(name ?? ''));

	if (!target) throw new Error(`No segment on ${net}`);

	return pcb.slice(0, target.index) + edit(target[0]) + pcb.slice(target.index + target[0].length);
};

const QSPI_NET = /QSPI_(SCLK|CLK)/;

// KiCad takes a track's net from the pads it touches when it loads a board, so a short has to join two pads.
const shortToGround = (pcb: string, board: Board) => {
	const track = board.copper.tracks.find((candidate) => QSPI_NET.test(candidate.net));

	if (!track) throw new Error(`No track on ${QSPI_NET}`);

	const [ground] = board.footprints
		.flatMap((part) => part.pads)
		.filter(
			(pad) =>
				isGround(pad.net) && (pad.layers.includes(track.layer) || pad.layers.includes('*.Cu'))
		)
		.sort((a, b) => distance(a, track.start) - distance(b, track.start));

	if (!ground) throw new Error(`No ground pad on ${track.layer}`);

	const segment = `\t(segment (start ${track.start.x} ${track.start.y}) (end ${ground.x} ${ground.y}) (width 0.2) (layer "${track.layer}") (net "${ground.net}") (uuid "6f1c2a52-6d55-4a8e-9a3e-5c0c0a1d0001"))\n)`;

	return pcb.replace(/\)\s*$/, segment);
};

export const TEXT_DEFECTS: ReadonlyArray<TextDefect> = [
	{
		id: 'track-0.08mm',
		description: "One QSPI clock segment narrowed to 0.08 mm, below PCBWay's 0.1 mm",
		check: 'DRC errors',
		expect: 'lower',
		edit: (pcb) =>
			editSegment(pcb, QSPI_NET, (segment) => segment.replace(/\(width [\d.]+\)/, '(width 0.08)'))
	},
	{
		id: 'track-shorted-to-gnd',
		description: 'A ground track added from the QSPI clock to the nearest ground pad on its layer',
		check: 'DRC errors',
		expect: 'lower',
		edit: shortToGround
	}
];
