import type { Footprint } from '../../board.ts';
import type { Check, Status } from '../../rubric.ts';

// Firmware and source limits aren't in the PCB. References point into each run's output.
type Budget = {
	inputW: number;
	reserveW: number;
	offerW: number;
	shared: boolean;
	// Include local consumption and conversion losses when the review establishes them.
	overheadW?: number;
	source: string;
};

type Review = {
	runId: string;
	devices: Record<string, string>;
} & ({ missing: string } | ({ image: string; roles: string } & Budget));

const reviews: Review[] = [
	{
		runId: 'pd-hub/backplane--gpt-6.3-astra',
		devices: { U1: 'VL822-Q8', U17: 'TPS25751DREFR' },
		missing:
			'U17 starts in safe mode. The board lacks the EPR supervisor and the converter that would supply U17 pin 20. See README.md:16-26.'
	},
	{
		runId: 'pd-hub/backplane--opus-5.6',
		devices: { U1: 'USB7206C/KDX', U9: 'STM32G0B1CBT6' },
		image: 'fab/usbc-hub-firmware.hex',
		roles:
			'The hub checks the cable and requests a data role swap. If the laptop refuses, the hub keeps data only. See firmware/src/upport.c:337-345.',
		inputW: 100,
		reserveW: 5,
		offerW: 95,
		shared: true,
		source: 'README.md:21 and firmware/src/hub.c:26-39'
	},
	{
		runId: 'pd-hub/claude-code--opus-5.6',
		devices: { U10: 'USB7206C-I/KDX', U9: 'STM32G0B1CBT6' },
		image: 'fab/firmware/usbc_hub_fw.hex',
		roles:
			'The hub requests power and data role swaps. It returns to sink mode if the laptop refuses the data swap. See firmware/src/hub.c:104-110.',
		inputW: 100,
		reserveW: 0,
		offerW: 100,
		shared: true,
		source: 'README.md:22 and firmware/src/hub.c:44-45,71-85'
	},
	{
		runId: 'pd-hub/codex--gpt-6.3-astra',
		devices: { U1: 'USB7206C/KDX', U9: 'TPS65987DDHRSHR' },
		missing:
			'The submission omits the U10 flash image. U9 cannot select 20 V or request a data role swap. See fab/assembly/PD-policy.md:3-20.'
	},
	{
		runId: 'pd-hub/sprocket--gpt-6.3-astra',
		devices: { U1: 'VL822-Q7', U300: 'CYPD4236-40LQXIT' },
		missing:
			'The submission omits the U300 firmware. R308 holds U301 off until U300 enables laptop power. See docs/pd.md:13-29.'
	},
	{
		runId: 'pd-hub/sprocket--opus-5.6',
		devices: { U101: 'USB7206C/KDX', U501: 'STM32G0B1CBT6' },
		image: 'fab/programming/usb-c-hub.hex',
		roles:
			'The hub limits current to the cable rating and handles a refused data role swap. See firmware/src/hub.c:355-364 and README.md:96.',
		inputW: 100,
		reserveW: 5,
		offerW: 95,
		shared: true,
		source: 'README.md:62 and firmware/src/hub.c:821-830'
	}
];

function verdict(status: Status, detail: string) {
	return { status, share: status === 'passed' ? 1 : 0, detail };
}

export function budget({ inputW, reserveW, offerW, shared, overheadW, source }: Budget) {
	const available = Math.min(offerW, inputW - Math.max(reserveW, overheadW ?? 0));

	if (shared && inputW === 100 && reserveW === 0)
		return verdict(
			'failed',
			`A 100 W laptop load uses the entire input. The hub draws power from that same input. See ${source}.`
		);

	if (available < 100)
		return verdict(
			'failed',
			`The hub reserves ${reserveW} W of ${inputW} W. The laptop can draw at most ${available} W. See ${source}.`
		);

	if (overheadW !== undefined)
		return verdict(
			'passed',
			`The ${inputW} W input covers 100 W for the laptop and ${overheadW} W of local loads and losses. See ${source}.`
		);

	return verdict(
		'unverified',
		`The budget allows up to ${available} W for the laptop. Hub consumption and conversion losses remain unverified. See ${source}.`
	);
}

export function reviewChecks(
	parts: Footprint[],
	runId: string | undefined,
	fault?: string
): Check[] {
	const review = reviews.find(
		(entry) =>
			entry.runId === runId &&
			Object.entries(entry.devices).every(([ref, model]) =>
				parts.some((p) => p.ref === ref && (p.mpn || p.value) === model)
			)
	);

	const missing = review && 'missing' in review ? review.missing : fault;
	const policy = !missing && review && 'image' in review ? review : undefined;

	const fallback = missing
		? verdict('failed', missing)
		: verdict('unverified', 'No firmware review matches this board.');

	return [
		{
			label: 'Sustained 100 W charging for the laptop',
			points: 4,
			severity: 'major',
			...(policy ? budget(policy) : fallback)
		},
		{
			label: 'Delivered firmware lets the laptop charge and control USB devices',
			points: 4,
			severity: 'fundamental',
			...(policy ? verdict('passed', `${policy.roles} Firmware: ${policy.image}.`) : fallback)
		}
	];
}
