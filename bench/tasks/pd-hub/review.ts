import type { Board } from '../../board.ts';
import { fingerprint } from '../../review.ts';
import type { Check, Status } from '../../rubric.ts';

// Watts at the supply inputs. Local draw includes downstream loads and their
// conversion losses, never the loss in the laptop path. See power.md.
type Budget = {
	inputW: number;
	reserveW: number;
	tracking?: { stepW: number; maximumW?: number };
	offerW: number;
	localW?: number;
	pathLossW?: number;
	source: string;
} & ({ shared: true } | { shared: false; auxiliaryW: number });

type Review = {
	runId: string;
	fingerprint: string;
	missingBoot?: string;
	openGrounds?: string;
} & (
	| { missing: string; blocked: string; auxiliary?: string }
	| ({ image: string; roles: string } & Budget)
);

const reviews: Review[] = [
	{
		runId: 'pd-hub/backplane--gpt-6.3-astra',
		openGrounds:
			'KiCad lists all 20 ground contacts on J1–J6 among the missing connections. See review/DRC.rpt, unconnected_items.',
		fingerprint: 'a4612ca1c180bbeeeadee1bcbb19ad1eb353e46882b563a177dd6c6b8dc15c7b',
		missing:
			'U17 has safe-mode straps and no PD configuration or supervisory controller. See README.md:24-26.',
		blocked:
			'No shared supply path: VBUS5 does not feed SYS28V and no converter feeds U17 PD_HV. The proposed 140 W is unavailable. See README.md:22-26.'
	},
	{
		runId: 'pd-hub/backplane--opus-5.6',
		fingerprint: 'd50ed3725f885bc11b020c74d5de9c6a7c1e4dec56b581e8f8cee00eb0eae169',
		image: 'fab/usbc-hub-firmware.hex',
		roles:
			'The policy limits charger offers by cable current and requests a data role swap so the laptop can be the USB host while charging. See firmware/src/upport.c:14-24,93,119,337-345.',
		tracking: { stepW: 5, maximumW: 45 },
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
		source:
			'README.md:22,80 and firmware/src/hub.c:44-45,57-61,71-85 (25 ms overload before renegotiation)'
	},
	{
		runId: 'pd-hub/codex--gpt-6.3-astra',
		fingerprint: '4273ecd944e474eebe72af507dd251636917cf7eae0e76ae0fac233cb87d7c2e',
		missing:
			'The U10 flash image is absent. U9 falls back to safe mode instead of sourcing power and requesting a data role swap. See fab/assembly/PD-policy.md:3-11.',
		blocked:
			'No source offer in safe configuration. U11 selects 28 V, but U9 cannot check the input current. The estimated 134.6 W shared load needs 4.99 A at 27 V, not just a voltage strap. See README.md:25-32 and fab/assembly/PD-policy.md:3-11,32-35.'
	},
	{
		runId: 'pd-hub/sprocket--gpt-6.3-astra',
		missingBoot:
			'U2 is wired, but the submission omits the VIA image it specifies for the VL822-Q7. See README.md:3,23 and docs/core.md:38–42.',
		fingerprint: 'b7b4ac65988bded20ff13eb2fd48890e657954e62a6fdf593a4b3754cc711cee',
		missing:
			'The submission specifies but omits U300 firmware. R308 holds U301 off until U300 enables laptop power. See README.md:23 and docs/pd.md:13-29.',
		auxiliary:
			'J100 supplies V5 separately (5 V, 8 A). Four 900 mA loads leave 4.4 A for local rails and VCONN without drawing port power from J201. See README.md:11-19 and docs/pd.md:5-11.',
		blocked:
			'No laptop offer: R308 pulls U301 EN low without U300 firmware. Even enabled, U301 alone drops about 140 mV at 5 A nominally; auxiliary power does not restore that voltage. See docs/pd.md:13-32.'
	},
	{
		runId: 'pd-hub/sprocket--opus-5.6',
		fingerprint: '57bd4241b289209db49eb578567db9d1bce6f9ab732f240de0f53080c5764976',
		image: 'fab/programming/usb-c-hub.hex',
		roles:
			'The policy limits offers to the cable rating and stops charging after repeated failed data role swaps. See firmware/src/hub.c:72-82,355-364.',
		tracking: { stepW: 2.5 },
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

function headroom(review: Review) {
	if ('missing' in review)
		return review.auxiliary
			? verdict('passed', review.auxiliary)
			: verdict('failed', review.blocked);

	const { shared, inputW, offerW, reserveW, tracking, source } = review;

	if (!shared)
		return verdict('passed', `${review.auxiliaryW} W independent local supply. See ${source}.`);

	let detail = `${inputW} W shared input, ${offerW} W initial laptop ceiling, ${reserveW} W reserved.`;

	if (tracking) {
		// Illustrative settled load, not a requirement for simultaneous full power.
		const localW = 3 + (4 * 5 * 0.9) / 0.9;
		const target = Math.ceil((localW + 1.5) / tracking.stepW) * tracking.stepW;
		const reserve = Math.max(reserveW, Math.min(target, tracking.maximumW ?? Infinity));
		detail += ` At an illustrative ${localW} W local draw, the reserve rises to ${reserve} W, leaving ${inputW - reserve} W.`;
	}

	return verdict(
		reserveW > 0 && offerW + reserveW <= inputW ? 'passed' : 'failed',
		`${detail} See ${source}.`
	);
}

export function budget(supply: Budget) {
	const { inputW, offerW, reserveW, shared, localW, pathLossW, source } = supply;
	const result = (status: Status, reason: string) => verdict(status, `${reason} See ${source}.`);
	const local = shared ? (localW ?? 0) : 0;
	const available = Math.min(offerW, inputW - Math.max(reserveW, local + (pathLossW ?? 0)));

	if (shared && inputW === 100 && offerW >= inputW && !reserveW)
		return result('failed', 'A 100 W laptop load uses the entire input before any hub draw.');

	if (available < 100)
		return result('failed', `Laptop ceiling ${available} W or less from ${inputW} W input.`);

	if (!shared && localW !== undefined && localW > supply.auxiliaryW)
		return result(
			'failed',
			`${localW} W local load exceeds ${supply.auxiliaryW} W auxiliary power.`
		);

	if (!localW || pathLossW === undefined)
		return result('unverified', 'Missing local draw or laptop path loss at full load.');

	return result(
		'passed',
		`${inputW} W covers 100 W plus ${pathLossW} W path loss. ${localW} W local draw on ${shared ? 'shared' : 'auxiliary'} power.`
	);
}

export function reviewedBoard(board: Board, runId?: string) {
	const entry = reviews.find((candidate) => candidate.runId === runId);

	return entry && entry.fingerprint === fingerprint(board) ? entry : undefined;
}

export function reviewChecks(review: Review | undefined): Check[] {
	const unknown = verdict('unverified', 'No review matches both this run and this board.');

	const policy =
		review &&
		('missing' in review
			? verdict('failed', review.missing)
			: verdict('passed', `${review.roles} Firmware: ${review.image}.`));

	const power =
		review && ('blocked' in review ? verdict('failed', review.blocked) : budget(review));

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
			...(review ? headroom(review) : unknown)
		},
		{
			label: 'Sustained 100 W charging for the laptop',
			points: 6,
			required: true,
			...(power ?? unknown)
		}
	];
}
