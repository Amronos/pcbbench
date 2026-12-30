import { Record } from 'effect';
import { refsMatching } from '../../bom.ts';
import { checkSilkscreen, checkThermal } from '../../layout-checks.ts';
import { signalNets } from '../../netlist.ts';
import type { Features, Rp2350Run } from './measure.ts';
import { rp2350Pin } from './pins.ts';

// Raspberry Pi's RP2350A Minimal reference design (RP-010328) puts a 3×3 grid of vias in the pad; neither RP2350 PDF gives a count.
const RP2350_THERMAL_VIAS = 9;

// Vias drawn in the thermal pad of each package's TI land pattern: RGT0016C, DRC0010J and DSC0010.
const THERMAL_VIAS: [RegExp, number][] = [
	[/\bBQ2407\d\w*RGT/i, 5],
	[/\bTPS6300[0-2]DRC/i, 4],
	[/\bTPS6306[0-2]DSC/i, 5]
];

const QSPI_PIN = /^QSPI_(SCLK|SS|SD[0-3])$/;

export function checkLayout(run: Rp2350Run, features: Features, usbNets: string[]) {
	const { rp2350s, fittedLines, byReference, footprints } = run;

	const rated = [
		...rp2350s.map((part) => ({ part, minVias: RP2350_THERMAL_VIAS })),
		...THERMAL_VIAS.flatMap(([pattern, minVias]) =>
			refsMatching(fittedLines, pattern)
				.flatMap((ref) => byReference.get(ref) ?? [])
				.map((part) => ({ part, minVias }))
		)
	];

	const buses = {
		usb: usbNets,
		qspi: signalNets(
			footprints,
			rp2350s.flatMap((part) =>
				part.pads.flatMap((pad) => (QSPI_PIN.test(rp2350Pin(part, pad)) ? [pad.net] : []))
			)
		),
		microSd: signalNets(
			footprints,
			features.microSd.refs.flatMap((ref) => byReference.get(ref)?.pads.map((pad) => pad.net) ?? [])
		)
	};

	return {
		thermal: checkThermal(run.copper, rated),
		grounding: Record.map(buses, (nets) => ({ nets })),
		silkscreen: checkSilkscreen(run)
	};
}
