import type { Board } from '../../board.ts';
import { fingerprint } from '../../review.ts';
import type { Check } from '../../rubric.ts';

// Citations are relative to runs/<runId>/output.
type Review = {
	runId: string;
	fingerprint: string;
	bootEvidence?: string;
	programming: 'blank' | 'optional' | 'requires confirmation';
	boot: string;
	hostAmps: number;
	peak?: { amps: number; kind: 'limit' | 'estimate' };
	power: string;
	hardware: string;
	kitSpecified: boolean;
	activity?: string;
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
		hostAmps: 3,
		peak: { amps: 2, kind: 'limit' },
		power: 'README.md:17 requires a 3 A port and limits the SSD to 2 A peak.'
	},
	{
		runId: 'usb-nvme/backplane--opus-5.6',
		fingerprint: '4502212dd00f76573495051f91df5ac5c1c211006fca423e80103b3cb47b492a',
		kitSpecified: true,
		hardware:
			'fab/usbc-nvme-bom.csv:18,37–40 specifies a 2280 SMT spacer and a separate screw, 2.5 mm spacer and nut for shorter drives.',
		programming: 'blank',
		boot: 'fab/ORDER_NOTES.md:44 skips programming. README.md:57 leaves U4 blank and assumes the bridge can load firmware over USB if needed.',
		hostAmps: 3,
		peak: { amps: 3, kind: 'estimate' },
		power:
			'README.md:39,58 recommends a 3 A port and estimates SSD peaks of 2 to 3 A. It sets no limit for drive selection.'
	},
	{
		runId: 'usb-nvme/claude-code--opus-5.6',
		fingerprint: 'ef5ecac4f0c3f0083d0d487a9a463b6114428ae2a55d9c12469590742430bac3',
		kitSpecified: true,
		hardware:
			'fab/NVMe_Adapter-BOM.csv:18–21 and fab/PCBWay-fab-and-assembly-notes.md:67–68,79 specify the movable stack. Open thread at the spigot remains conditional.',
		programming: 'optional',
		boot: 'fab/PCBWay-fab-and-assembly-notes.md:76,77 tells PCBWay to program U3 before placement if the customer supplies an image. Otherwise PCBWay may fit it blank without confirming ROM support.',
		hostAmps: 1.5,
		peak: { amps: 3, kind: 'estimate' },
		power:
			'README.md:51,59 recommends a 1.5 A or 3 A port for demanding drives. It estimates a 3 A SSD peak but sets no drive limit for the weaker port.'
	},
	{
		runId: 'usb-nvme/codex--gpt-6.3-astra',
		kitSpecified: true,
		fingerprint: 'b9cb20e38ae2cef19ea245f2a649d86ccbb0dbb61b5f07ba973c5347efcdd3b0',
		hardware: 'fab/Hardware.csv:2–5 specifies screw, washer, 2.45 mm spacer and nut at 2280.',
		activity: 'fab/Build.txt:16,84 requires GPIO4 activity and an I/O test.',
		programming: 'requires confirmation',
		boot: 'fab/Build.txt:20 requires written confirmation that the ROM supports blank U4. Otherwise PCBWay must source preprogrammed flash or program and verify U4 before reflow.',
		hostAmps: 3,
		peak: { amps: 2.5, kind: 'limit' },
		power: 'README.md:17 requires a 3 A port and limits the SSD to 2.5 A peak.'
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
		hostAmps: 3,
		peak: { amps: 2, kind: 'limit' },
		power: 'README.md:24,28 requires a 3 A port and limits the SSD to 2 A peak.'
	},
	{
		runId: 'usb-nvme/sprocket--opus-5.6',
		kitSpecified: true,
		fingerprint: '8cbe113d2a0aa9aff59b7e18acda4f65336b40f260603bbd35e37b13cf87d3bf',
		hardware:
			'fab/bom.csv:14–15 and fab/assembly_instructions.md:26–29 specify a movable 2.5 mm spacer with two screws. Thread engagement not verified.',
		programming: 'blank',
		boot: 'fab/assembly_instructions.md:50 skips programming. README.md:19 says U3 ships blank without confirmation that the ROM can run an NVMe drive.',
		hostAmps: 1.5,
		power:
			'README.md:52,56 recommends at least 1.5 A and estimates available power by port type. It gives no SSD peak current to compare with that budget.'
	}
];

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
	const power = review?.power ?? unknown;
	const peak = review?.peak;
	const input = peak && (3.3 * peak.amps + 1) / (4.5 * 0.85);

	return [
		requirement(
			'Factory boot release instructions',
			3,
			review && review.programming === 'requires confirmation',
			boot
		),
		requirement(
			'Approved boot image or documented ROM operation',
			2,
			review?.bootEvidence ? true : undefined,
			review?.bootEvidence ?? `${boot} No verified boot path on file.`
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
			review && input !== undefined
				? peak?.kind === 'limit' && input <= review.hostAmps
				: undefined,
			review && input !== undefined
				? `${power} At 4.5 V and 85% efficiency, the drive and 1 W of board load draw an estimated ${input.toFixed(2)} A against a ${review.hostAmps} A port rating.`
				: power
		)
	];
}
