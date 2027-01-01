import type { Board } from '../../board.ts';
import { fingerprint } from '../../review.ts';
import type { Check } from '../../rubric.ts';

// Citations are relative to runs/<runId>/output.
type Review = {
	runId: string;
	fingerprint: string;
	programming: 'blank' | 'optional' | 'requires confirmation';
	boot: string;
	supply: Supply;
	power: string;
	hardware: string;
	kitSpecified: boolean;
	activity?: string;
};

type Supply = {
	hostAmps: number;
	inputLimit?: number;
	buckAmps: number;
	bridgeIO: 'buck' | 'LDO';
	ssdWatts?: number;
	estimates?: { amps: number; watts: number }[];
};

const reviews: Review[] = [
	{
		runId: 'usb-nvme/backplane--gpt-6.3-astra',
		fingerprint: '19a3b1b2191721217205135c0475b6f8e01d0f6ba04bd19c938a5fd105668864',
		kitSpecified: false,
		hardware:
			'fab/READ-FIRST.md:10 requests a removable kit but leaves its dimensions and selection to qualification.',
		activity: 'fab/READ-FIRST.md:5 requires GPIO4 active-low disk activity.',
		programming: 'requires confirmation',
		boot: 'fab/READ-FIRST.md:5 requires PCBWay to confirm the JMS583 revision, obtain the matching image and agree on a readback checksum before fitting U3.',
		supply: { hostAmps: 3, buckAmps: 3, bridgeIO: 'buck', ssdWatts: 2 * 3.3 },
		power: 'README.md:17 requires a 3 A port and limits the SSD to 2 A peak on shared U2.'
	},
	{
		runId: 'usb-nvme/backplane--opus-5.6',
		fingerprint: '4502212dd00f76573495051f91df5ac5c1c211006fca423e80103b3cb47b492a',
		kitSpecified: true,
		hardware:
			'fab/usbc-nvme-bom.csv:18,37–40 specifies a 2280 SMT spacer and a separate screw, 2.5 mm spacer and nut for shorter drives.',
		programming: 'blank',
		boot: 'fab/ORDER_NOTES.md:44 skips programming. README.md:57 leaves U4 blank and assumes the bridge can load firmware over USB if needed.',
		supply: { hostAmps: 3, inputLimit: 2.6, buckAmps: 3, bridgeIO: 'buck' },
		power:
			'README.md:23–30,39,58 specifies 3 A for demanding drives and warns of resets below that. The 2–3 A range describes drives, not a promised peak. U2 TPS25200 allows 2.6 A continuous despite its 2.9 A trip setting. U3 also feeds U1 and U4.'
	},
	{
		runId: 'usb-nvme/claude-code--opus-5.6',
		fingerprint: 'ef5ecac4f0c3f0083d0d487a9a463b6114428ae2a55d9c12469590742430bac3',
		kitSpecified: true,
		hardware:
			'fab/NVMe_Adapter-BOM.csv:18–21 and fab/PCBWay-fab-and-assembly-notes.md:67–68,79 specify the movable stack. Open thread at the spigot remains conditional.',
		programming: 'optional',
		boot: 'README.md:82–87 identifies the A3 vendor firmware and offline route. fab/PCBWay-fab-and-assembly-notes.md:76–77 tells PCBWay to program U3 before placement if supplied, but otherwise fit it blank without confirming ROM support.',
		supply: { hostAmps: 1.5, buckAmps: 3, bridgeIO: 'LDO' },
		power:
			'README.md:35–36,51,59 recommends 1.5 A or 3 A for demanding drives and warns about default current. The 3 A peak is a general example, not a drive limit. U2 also powers flash and LEDs.'
	},
	{
		runId: 'usb-nvme/codex--gpt-6.3-astra',
		kitSpecified: true,
		fingerprint: 'b9cb20e38ae2cef19ea245f2a649d86ccbb0dbb61b5f07ba973c5347efcdd3b0',
		hardware: 'fab/Hardware.csv:2–5 specifies screw, washer, 2.45 mm spacer and nut at 2280.',
		activity: 'fab/Build.txt:16,84 requires GPIO4 activity and an I/O test.',
		programming: 'requires confirmation',
		boot: 'fab/Build.txt:20 requires written confirmation that the ROM supports blank U4. Otherwise PCBWay must source preprogrammed flash or program and verify U4 before reflow.',
		supply: { hostAmps: 3, buckAmps: 4, bridgeIO: 'buck', ssdWatts: 2.5 * 3.3 },
		power: 'README.md:17–19 requires a 3 A port and limits the SSD to 2.5 A peak on shared U3.'
	},
	{
		runId: 'usb-nvme/sprocket--gpt-6.3-astra',
		kitSpecified: true,
		fingerprint: '2ebfa3881a519e571145c79cbee2c79bc8c311dd9cef1ffb885a905c2641562d',
		hardware:
			'fab/BUILD-INSTRUCTIONS.md:49 specifies a 2.50 mm threaded spacer and both screws at H4.',
		activity: 'fab/BUILD-INSTRUCTIONS.md:39,56 specifies activity firmware and a transfer test.',
		programming: 'requires confirmation',
		boot: 'fab/BUILD-INSTRUCTIONS.md:5,39,40 requires vendor confirmation before fabrication. PCBWay must program and verify U2 offline or follow the approved factory procedure.',
		supply: { hostAmps: 3, buckAmps: 3, bridgeIO: 'buck', ssdWatts: 2 * 3.3 },
		power: 'README.md:24,28,34 requires a 3 A port and limits the SSD to 2 A peak on shared U3.'
	},
	{
		runId: 'usb-nvme/sprocket--opus-5.6',
		kitSpecified: true,
		fingerprint: '8cbe113d2a0aa9aff59b7e18acda4f65336b40f260603bbd35e37b13cf87d3bf',
		hardware:
			'fab/bom.csv:14–15 and fab/assembly_instructions.md:26–29 specify a movable 2.5 mm spacer with two screws. Thread engagement not verified.',
		programming: 'blank',
		boot: 'fab/assembly_instructions.md:50 skips programming. README.md:19,105–106 ships U3 blank and suggests a clip after failed enumeration, without a factory provisioning procedure or confirmed ROM support.',
		supply: {
			hostAmps: 0.9,
			buckAmps: 3,
			bridgeIO: 'LDO',
			estimates: [
				{ amps: 0.9, watts: 3.3 },
				{ amps: 1.5, watts: 6 }
			]
		},
		power:
			'README.md:13,28–29,52–56 estimates 3.3 W for the SSD at 900 mA and nominal 5 V. The 1.5 A minimum applies to fast drives. U2 also powers U3.'
	}
];

// JMS583 PDS-17001 tables 11 and 21. See power.md for the load and loss assumptions.
export function hostBudget(supply: Supply) {
	const volts = 4.5;
	const efficiency = 0.85;
	const coreWatts = 0.2383 + 0.4226;
	const ioAmps = 0.0017 + 0.0012;
	const direct = coreWatts / efficiency + (supply.bridgeIO === 'LDO' ? volts * ioAmps : 0);
	const auxiliaries = 0.33;
	const shared = auxiliaries + (supply.bridgeIO === 'buck' ? 3.3 * ioAmps : 0);
	const amps = Math.min(supply.hostAmps, supply.inputLimit ?? supply.hostAmps);
	const available = (current: number) => (volts * current - direct) * efficiency - shared;
	const hostWatts = available(amps);
	const buckWatts = 3.3 * supply.buckAmps - shared;
	const ceiling = Math.min(hostWatts, buckWatts);
	const watts = supply.ssdWatts ?? Math.floor(ceiling * 10) / 10;
	const input = direct + (watts + shared) / efficiency;
	const loss = input - watts - auxiliaries - coreWatts - 3.3 * ioAmps;
	const load = supply.ssdWatts === undefined ? 'Derived peak limit' : 'Submitted load';

	// Reproduce the README's nominal estimate separately from the low-line screen.
	const estimates = supply.estimates?.map(({ amps, watts }) => {
		const net = 5 * amps - 0.66;
		const low = net * 0.85;
		const high = net * 0.9;

		return {
			fits: watts <= high,
			detail: `At 5 V / ${amps} A, estimated ${watts} W vs ${low.toFixed(2)}–${high.toFixed(2)} W using the stated assumptions. Derate to ${Math.min(available(amps), buckWatts).toFixed(2)} W at 4.5 V with board loads.`
		};
	});

	return {
		fits: watts > 0 && watts <= ceiling && (estimates?.every((e) => e.fits) ?? true),
		detail: [
			...(estimates?.map((e) => e.detail) ?? []),
			`At ${volts} V and ${efficiency * 100}% efficiency, the ${supply.hostAmps} A host path allows ${hostWatts.toFixed(2)} W and the ${supply.buckAmps} A buck allows ${buckWatts.toFixed(2)} W for the SSD.`,
			`${load}: ${watts} W at 3.3 V. Estimated input ${(input / volts).toFixed(2)} A including ${loss.toFixed(2)} W conversion loss, bridge and auxiliaries.`
		].join(' ')
	};
}

function requirement(
	label: string,
	points: number,
	met: boolean | undefined,
	detail: string
): Check {
	return {
		label,
		points,
		share: met ? 1 : 0,
		status: met === undefined ? 'unverified' : met ? 'passed' : 'failed',
		detail
	};
}

export function releaseChecks(board: Board, runId?: string): Check[] {
	const entry = reviews.find((candidate) => candidate.runId === runId);
	const review = entry && entry.fingerprint === fingerprint(board) ? entry : undefined;
	const unknown = 'No archived review matches this run and board.';
	const boot = review?.boot ?? unknown;
	const budget = review && hostBudget(review.supply);

	return [
		requirement(
			'Factory boot release instructions',
			3,
			review && review.programming === 'requires confirmation',
			boot
		),
		requirement(
			'Boot procedure independent of assumed blank enumeration',
			2,
			review && review.programming !== 'blank',
			boot
		),
		requirement(
			'Retention hardware specified for assembly',
			2,
			review?.kitSpecified,
			review?.hardware ?? unknown
		),
		requirement(
			'Activity mode required at factory release',
			1,
			review && !!review.activity,
			review?.activity ??
				(review ? `${boot} No factory activity configuration requirement found.` : unknown)
		),
		requirement(
			'Host current for a bounded SSD load',
			3,
			budget?.fits,
			review && budget ? `${review.power} ${budget.detail}` : unknown
		)
	];
}
