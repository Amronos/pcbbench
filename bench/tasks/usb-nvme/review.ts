import type { Check } from '../../rubric.ts';

const provisionPoints = { blank: 0, optional: 1, hold: 2 };

// Citations are relative to runs/<runId>/output.
type Review = {
	runId: string;
	flash: string;
	provision: keyof typeof provisionPoints;
	boot: string;
	ssdPeakAmps?: number;
	power: string;
};

const reviews: Review[] = [
	{
		runId: 'usb-nvme/backplane--gpt-6.3-astra',
		flash: 'W25Q16JV',
		provision: 'hold',
		boot: 'fab/READ-FIRST.md:3–5 and fab/BOM.csv U1/U3: The BOM omits the JMS583 revision. Assembly must wait for confirmation of the revision, an authorized GPIO4 image and agreement on readback before installation. The package lacks the binary.',
		ssdPeakAmps: 2,
		power:
			'README.md:17–18: The design requires a 3 A source and limits SSD selection to 2 A peak. U2 AP61302 starts with VBUS without checking available current.'
	},
	{
		runId: 'usb-nvme/backplane--opus-5.6',
		flash: 'GD25Q16E',
		provision: 'blank',
		boot: 'fab/ORDER_NOTES.md:44–48 and README.md:57: The factory fits A3 or A2 and leaves U4 blank. USB recovery assumes the bridge exposes a loader with blank flash.',
		power:
			'README.md:30,39,58: The author estimates 2–3 A drive peaks and recommends a 3 A host but sets no drive limit. U2 TPS25200 has a fixed limit of about 2.9 A regardless of the current advertised on CC.'
	},
	{
		runId: 'usb-nvme/claude-code--opus-5.6',
		flash: 'W25X10CL',
		provision: 'optional',
		boot: 'fab/NVMe_Adapter-BOM.csv calls for programming U3, but fab/PCBWay-fab-and-assembly-notes.md:76–77 allows blank flash. README.md:78–87 describes offline programming but supplies no A3 image or confirmation of flash compatibility.',
		power:
			'README.md:51,59 suggests 1.5 or 3 A for demanding drives. A 3 A drive peak alone needs 9.9 W, more than a 5 V, 1.5 A host can supply. U2 soft start does not enforce the host current limit.'
	},
	{
		runId: 'usb-nvme/codex--gpt-6.3-astra',
		flash: 'W25X40CL',
		provision: 'hold',
		boot: 'fab/Build.txt:15–28 and fab/BOM.csv U1/U4 require written confirmation that the ROM boots with erased flash or approved programming and verification before reflow. The package contains neither confirmation nor a binary.',
		ssdPeakAmps: 2.5,
		power:
			'README.md:17–19,31: The design requires a 3 A source and limits SSD selection to 2.5 A peak. U2 TPS22975 controls the SYS5 rise time but accepts weaker sources.'
	},
	{
		runId: 'usb-nvme/sprocket--gpt-6.3-astra',
		flash: 'W25X40CL',
		provision: 'hold',
		boot: 'fab/BUILD-INSTRUCTIONS.md:5,39–41 requires vendor confirmation for A3 and U2. The factory must program and verify the flash offline or follow a documented provisioning procedure. The linked updater is not a factory image.',
		ssdPeakAmps: 2,
		power:
			'README.md:24,28,34: The design requires a 3 A source and limits SSD selection to 2 A peak. The SSD shares U3 TPS62A03 with the bridge and has no separate power switch.'
	},
	{
		runId: 'usb-nvme/sprocket--opus-5.6',
		flash: 'W25X40CL',
		provision: 'blank',
		boot: 'fab/assembly_instructions.md:16,50 and README.md:19,88,106: The factory fits A3 and leaves U3 blank. A programming clip can reach U3, but the package lacks firmware and evidence of GPIO4 activity.',
		power:
			'README.md:43,52–56 estimates port power but sets no drive startup limit. U2 starts while the bridge is in reset. A 1.5 A source cannot supply the full 9.9 W rail.'
	}
];

export function releaseChecks(runId: string | undefined, flash: string): Check[] {
	const review = reviews.find((entry) => entry.runId === runId && flash.includes(entry.flash));
	const unknown = 'No matching review of the submitted manufacturing package.';
	const peak = review?.ssdPeakAmps;
	// Apply the same assumptions to each drive limit (Reeds README.md:17).
	const hostAmps = peak === undefined ? undefined : (3.3 * peak + 1) / (4.5 * 0.85);

	const budget =
		hostAmps === undefined
			? 'No SSD peak limit paired with a required source is on record.'
			: `Estimated host current before transients: ${hostAmps.toFixed(2)} A at 4.5 V, 85% efficiency and 1 W overhead.`;

	return [
		{
			label: 'Bridge firmware and erased-flash boot',
			points: 3,
			share: review ? provisionPoints[review.provision] / 3 : 0,
			status: 'unverified',
			severity: 'fundamental',
			detail: `${review?.boot ?? unknown} One point each for a factory provisioning plan, verification required before release and a demonstrated NVMe boot. Mask ROM alone does not prove the drive boots.`
		},
		{
			label: 'Host current versus SSD startup',
			points: 3,
			share: hostAmps === undefined ? 0 : (1 + Number(hostAmps <= 3)) / 3,
			status: 'unverified',
			severity: 'fundamental',
			detail: `${review?.power ?? unknown} ${budget} One point each for a specified peak load, staying within the source budget and verified startup. Rd does not guarantee 3 A. Startup verification needs attach current and minimum rail voltage measurements, plus evidence that the board respects default and 1.5 A host limits.`
		}
	];
}
