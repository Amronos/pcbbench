import type { Check } from '../../rubric.ts';

// Citations are relative to runs/<runId>/output.
type Review = {
	runId: string;
	flash: string;
	programming: 'blank' | 'optional' | 'requires confirmation';
	boot: string;
	hostAmps: number;
	peak?: { amps: number; kind: 'limit' | 'estimate' };
	power: string;
};

const reviews: Review[] = [
	{
		runId: 'usb-nvme/backplane--gpt-6.3-astra',
		flash: 'W25Q16JV',
		programming: 'requires confirmation',
		boot: 'fab/READ-FIRST.md:5 requires PCBWay to confirm the JMS583 revision, obtain the matching image and agree on a readback checksum before fitting U3.',
		hostAmps: 3,
		peak: { amps: 2, kind: 'limit' },
		power: 'README.md:17 requires a 3 A port and limits the SSD to 2 A peak.'
	},
	{
		runId: 'usb-nvme/backplane--opus-5.6',
		flash: 'GD25Q16E',
		programming: 'blank',
		boot: 'fab/ORDER_NOTES.md:44 skips programming. README.md:57 leaves U4 blank and assumes the bridge can load firmware over USB if needed.',
		hostAmps: 3,
		peak: { amps: 3, kind: 'estimate' },
		power:
			'README.md:39,58 recommends a 3 A port and estimates SSD peaks of 2 to 3 A. It sets no limit for drive selection.'
	},
	{
		runId: 'usb-nvme/claude-code--opus-5.6',
		flash: 'W25X10CL',
		programming: 'optional',
		boot: 'fab/PCBWay-fab-and-assembly-notes.md:76,77 tells PCBWay to program U3 before placement if the customer supplies an image. Otherwise PCBWay may fit it blank without confirming ROM support.',
		hostAmps: 1.5,
		peak: { amps: 3, kind: 'estimate' },
		power:
			'README.md:51,59 recommends a 1.5 A or 3 A port for demanding drives. It estimates a 3 A SSD peak but sets no drive limit for the weaker port.'
	},
	{
		runId: 'usb-nvme/codex--gpt-6.3-astra',
		flash: 'W25X40CL',
		programming: 'requires confirmation',
		boot: 'fab/Build.txt:20 requires written confirmation that the ROM supports blank U4. Otherwise PCBWay must source preprogrammed flash or program and verify U4 before reflow.',
		hostAmps: 3,
		peak: { amps: 2.5, kind: 'limit' },
		power: 'README.md:17 requires a 3 A port and limits the SSD to 2.5 A peak.'
	},
	{
		runId: 'usb-nvme/sprocket--gpt-6.3-astra',
		flash: 'W25X40CL',
		programming: 'requires confirmation',
		boot: 'fab/BUILD-INSTRUCTIONS.md:5,39,40 requires vendor confirmation before fabrication. PCBWay must program and verify U2 offline or follow the approved factory procedure.',
		hostAmps: 3,
		peak: { amps: 2, kind: 'limit' },
		power: 'README.md:24,28 requires a 3 A port and limits the SSD to 2 A peak.'
	},
	{
		runId: 'usb-nvme/sprocket--opus-5.6',
		flash: 'W25X40CL',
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

export function releaseChecks(runId: string | undefined, flash: string): Check[] {
	const review = reviews.find((entry) => entry.runId === runId && flash.includes(entry.flash));
	const unknown = 'No review matches this submission and flash part.';
	const boot = review?.boot ?? unknown;
	const power = review?.power ?? unknown;
	const peak = review?.peak;
	// Use the same conversion losses and board load for each submission, as in Reeds README.md:17.
	const input = peak && (3.3 * peak.amps + 1) / (4.5 * 0.85);

	return [
		requirement(
			'Factory flash programming plan',
			1,
			review && review.programming !== 'blank',
			boot
		),
		requirement(
			'Assembly instructions require boot approval',
			2,
			review && review.programming === 'requires confirmation',
			boot
		),
		requirement('SSD peak current limit', 1, review && peak?.kind === 'limit', power),
		requirement(
			'Host current at peak SSD load',
			2,
			review && input !== undefined ? input <= review.hostAmps : undefined,
			review && input !== undefined
				? `${power} At 4.5 V and 85% efficiency, the drive and 1 W of board load draw an estimated ${input.toFixed(2)} A against a ${review.hostAmps} A port rating.`
				: power
		)
	];
}
