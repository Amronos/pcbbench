import type { Board } from '../../board.ts';
import { fingerprint } from '../../review.ts';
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
	fingerprint: string;
} & (
	| { missing: string; blocked: string; budgetStatus: 'failed' | 'unverified' }
	| ({ image: string; roles: string } & Budget)
);

const reviews: Review[] = [
	{
		runId: 'pd-hub/backplane--gpt-6.3-astra',
		fingerprint: 'a4612ca1c180bbeeeadee1bcbb19ad1eb353e46882b563a177dd6c6b8dc15c7b',
		missing:
			'U17 has safe-mode straps and no PD configuration or supervisory controller. See README.md:24-26.',
		budgetStatus: 'failed',
		blocked:
			'The proposed 140 W input lacks the controller to request 28 V and the converter to feed U17. See README.md:22-26.'
	},
	{
		runId: 'pd-hub/backplane--opus-5.6',
		fingerprint: 'd50ed3725f885bc11b020c74d5de9c6a7c1e4dec56b581e8f8cee00eb0eae169',
		image: 'fab/usbc-hub-firmware.hex',
		roles:
			'The policy limits charger offers by cable current and requests a data role swap so the laptop can be the USB host while charging. See firmware/src/upport.c:14-24,93,119,337-345.',
		inputW: 100,
		reserveW: 5,
		offerW: 95,
		shared: true,
		source: 'README.md:21, firmware/src/hub.c:26-39 and firmware/src/upport.c:14-24'
	},
	{
		runId: 'pd-hub/claude-code--opus-5.6',
		fingerprint: '687abb0da2f8db5d7f68137b736edf890b3a3faabfa14ff5f4e162c59d13c596',
		image: 'fab/firmware/usbc_hub_fw.hex',
		roles:
			'The policy requests power or data role swaps and gates hub attachment on the USB device role. See firmware/src/hub.c:48-53,99-110 and firmware/src/pd.c:249,278-280.',
		inputW: 100,
		reserveW: 0,
		offerW: 100,
		shared: true,
		source: 'README.md:22 and firmware/src/hub.c:44-45,71-85'
	},
	{
		runId: 'pd-hub/codex--gpt-6.3-astra',
		fingerprint: '4273ecd944e474eebe72af507dd251636917cf7eae0e76ae0fac233cb87d7c2e',
		missing:
			'The U10 flash image is absent. U9 falls back to safe mode instead of sourcing power and requesting a data role swap. See fab/assembly/PD-policy.md:3-11.',
		budgetStatus: 'unverified',
		blocked:
			'The estimated 134.6 W demand fits a 140 W supply, but the two controllers lack a budget link. Available current and conversion margin remain unverified. See README.md:30-32.'
	},
	{
		runId: 'pd-hub/sprocket--gpt-6.3-astra',
		fingerprint: 'b7b4ac65988bded20ff13eb2fd48890e657954e62a6fdf593a4b3754cc711cee',
		missing:
			'The submission specifies but omits U300 firmware. R308 holds U301 off until U300 enables laptop power. See README.md:23 and docs/pd.md:13-29.',
		budgetStatus: 'unverified',
		blocked:
			'Auxiliary power covers local loads. U301 drops about 140 mV at 5 A. The input ceiling alone does not establish an in-tolerance 20 V, 5 A output. See docs/pd.md:31-32.'
	},
	{
		runId: 'pd-hub/sprocket--opus-5.6',
		fingerprint: '57bd4241b289209db49eb578567db9d1bce6f9ab732f240de0f53080c5764976',
		image: 'fab/programming/usb-c-hub.hex',
		roles:
			'The policy limits offers to the cable rating and stops charging after repeated failed data role swaps. See firmware/src/hub.c:72-82,355-364.',
		inputW: 100,
		reserveW: 5,
		offerW: 95,
		shared: true,
		source: 'README.md:62 and firmware/src/hub.c:13,72-82,821-830'
	}
];

function verdict(status: Status, detail: string) {
	return { status, share: status === 'passed' ? 1 : 0, detail };
}

export function budget({ inputW, reserveW, offerW, shared, overheadW, source }: Budget) {
	const available = Math.min(offerW, inputW - Math.max(reserveW, overheadW ?? 0));

	if (shared && inputW === 100 && offerW >= 100 && reserveW === 0)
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

export function reviewChecks(board: Board, runId?: string): Check[] {
	const entry = reviews.find((candidate) => candidate.runId === runId);
	const review = entry && entry.fingerprint === fingerprint(board) ? entry : undefined;
	const unknown = verdict('unverified', 'No review matches both this run and this board.');

	const policy =
		review &&
		('missing' in review
			? verdict('failed', review.missing)
			: verdict('passed', `${review.roles} Firmware: ${review.image}.`));

	const power =
		review && ('blocked' in review ? verdict(review.budgetStatus, review.blocked) : budget(review));

	return [
		{
			label: 'Delivered PD policy for laptop charging and USB host operation',
			points: 6,
			severity: 'major',
			...(policy ?? unknown)
		},
		{
			label: 'PD offer leaves input capacity for the hub',
			points: 2,
			...(review && 'offerW' in review
				? verdict(
						!review.shared ||
							(review.reserveW > 0 && review.offerW + review.reserveW <= review.inputW)
							? 'passed'
							: 'failed',
						`${review.inputW} W input, ${review.offerW} W initial laptop ceiling, ${review.reserveW} W reserved. See ${review.source}.`
					)
				: review
					? verdict('unverified', review.blocked)
					: unknown)
		},
		{
			label: 'Sustained 100 W charging for the laptop',
			points: 6,
			required: true,
			...(power ?? unknown)
		}
	];
}
