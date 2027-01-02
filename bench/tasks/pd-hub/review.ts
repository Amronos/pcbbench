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
} & ({ shared: true } | { shared: false; auxiliaryW: number; derating?: string });

// Both pass-through policies reject fixed profiles above 20 V. Assume 5 A cables.
export function passThrough(profilesV: number[]) {
	const inputW = 5 * Math.max(0, ...profilesV.filter((v) => v <= 20));
	const reserveW = 5;

	return { inputW, reserveW, offerW: Math.max(0, inputW - reserveW), shared: true } as const;
}

const fixedProfilesV = [5, 9, 15, 20, 28, 36, 48];

type Review = {
	runId: string;
	fingerprint: string;
	openGrounds?: string;
} & (
	| { missing: string; blocked: string }
	| ({ roles: string; control: string; controlFault?: string; capacityFault?: string } & Budget)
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
		control:
			'Fixed profiles through 20 V. Subtract the reserve, clamp to the cable rating and round down to 50 mA. firmware/src/upport.c:14-27,91-120; firmware/test/test_hub.c:170-188.',
		roles:
			'The policy limits charger offers by cable current and requests a data role swap so the laptop can be the USB host while charging. See firmware/src/upport.c:14-24,93,119,337-345.',
		tracking: { stepW: 5, maximumW: 45 },
		...passThrough(fixedProfilesV),
		source: 'README.md:21, firmware/src/hub.c:26-39 and firmware/src/upport.c:14-24'
	},
	{
		runId: 'pd-hub/claude-code--opus-5.6',
		fingerprint: '687abb0da2f8db5d7f68137b736edf890b3a3faabfa14ff5f4e162c59d13c596',
		control:
			'Select at most 20 V, 5 A. Normal advertisements limit unidentified cables to 3 A. firmware/src/pd.c:143-155,249-250.',
		controlFault:
			'Request validation uses the original list, not the cable-limited copy. A request above the advertised cable limit can pass. See firmware/src/pd.c:157-159,249-250.',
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
		roles:
			'U9 source-only, swap to USB device, keep the hub detached on rejection. Generate and verify U10 with the access-controlled TI tool before assembly. See fab/assembly/PD-policy.md:3-11.',
		control:
			'U11 requests 28 V. The U9 configuration specifies 5/9/15/20 V selection through U12, 3 A until cable identification, then up to 5 A. See fab/assembly/PD-policy.md:13-34.',
		capacityFault:
			'U9 cannot read the current authorized at U11 before offering laptop power. Selecting 28 V does not establish 5 A. See fab/assembly/PD-policy.md:34.',
		inputW: 28 * 5,
		reserveW: 0,
		offerW: 20 * 5,
		shared: true,
		localW: (18.4 + 6) / 0.9,
		pathLossW: 101 / 0.94 - 100,
		source: 'README.md:25-32, conditional on a 28 V / 5 A contract and programming U10'
	},
	{
		runId: 'pd-hub/sprocket--gpt-6.3-astra',
		fingerprint: 'b7b4ac65988bded20ff13eb2fd48890e657954e62a6fdf593a4b3754cc711cee',
		roles:
			'U300 port 1 sinks charger power. Port 0 sources it and swaps data roles before attaching the hub. See docs/pd.md:13-29.',
		control:
			'The specification limits both cables, sequences the two contracts and opens U301 on faults. See docs/pd.md:24-29.',
		controlFault:
			'No board-specific control logic implements that sequence. R308 holds the switch off by default. The VIA image is separate. See README.md:23 and docs/pd.md:13-29.',
		inputW: 20 * 5,
		reserveW: 0,
		offerW: 20 * 5,
		shared: false,
		auxiliaryW: 5 * 8,
		derating:
			'The 5 A input ceiling includes sense and switch current. The policy subtracts overhead before offering current to the laptop, so it does not specify a full 20 V, 5 A offer.',
		source: 'docs/pd.md:11,27-32 (J100 powers the hub separately)'
	},
	{
		runId: 'pd-hub/sprocket--opus-5.6',
		fingerprint: '57bd4241b289209db49eb578567db9d1bce6f9ab732f240de0f53080c5764976',
		control:
			'Fixed profiles through 20 V. Subtract the reserve and enforce the cable limit. See firmware/src/hub.c:28,70-90,287-300 and firmware/test/sim.c:559-564.',
		roles:
			'The policy limits offers to the cable rating and stops charging after repeated failed data role swaps. See firmware/src/hub.c:72-82,355-364.',
		tracking: { stepW: 2.5 },
		...passThrough(fixedProfilesV),
		source: 'README.md:62,78 and firmware/src/hub.c:13,28,72-82,821-830'
	}
];

function verdict(status: Status, detail: string) {
	return { status, share: status === 'passed' ? 1 : 0, detail };
}

function headroom(review: Review) {
	if ('missing' in review) return verdict('failed', review.blocked);

	if (review.capacityFault) return verdict('failed', review.capacityFault);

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

	if (!shared && supply.derating) return result('failed', supply.derating);

	if (supply.tracking && offerW < 100)
		return result(
			'failed',
			`Higher-voltage charger modes are rejected. At 20 V and 5 A, reserving at least ${reserveW} W leaves at most ${offerW} W for the laptop.`
		);
	const local = shared ? (localW ?? 0) : 0;
	const available = Math.min(offerW, inputW - Math.max(reserveW, local + (pathLossW ?? 0)));

	if (shared && inputW === 100 && offerW >= inputW && !reserveW)
		return result('failed', 'A 100 W laptop load uses the entire input before any hub draw.');

	if (available < 100)
		return result(
			'failed',
			`The offer and load budget cannot sustain 100 W from ${inputW} W input.`
		);

	if (!shared && localW !== undefined && localW > supply.auxiliaryW)
		return result(
			'failed',
			`${localW} W local load exceeds ${supply.auxiliaryW} W auxiliary power.`
		);

	if (!localW || pathLossW === undefined)
		return result('unverified', 'Missing local draw or laptop path loss at full load.');

	return result(
		'passed',
		`${inputW} W covers 100 W plus ${pathLossW.toFixed(2)} W path loss. ${localW.toFixed(2)} W local draw on ${shared ? 'shared' : 'auxiliary'} power.`
	);
}

export function reviewedBoard(board: Board, runId?: string) {
	const entry = reviews.find((candidate) => candidate.runId === runId);

	return entry && entry.fingerprint === fingerprint(board) ? entry : undefined;
}

function controls(review: Review) {
	if ('missing' in review) return verdict('failed', review.missing);

	if (!review.controlFault) return verdict('passed', review.control);

	return { ...verdict('failed', `${review.control} ${review.controlFault}`), share: 3 / 5 };
}

export function reviewChecks(review: Review | undefined): Check[] {
	const unknown = verdict('unverified', 'No review matches both this run and this board.');

	const policy =
		review &&
		('missing' in review ? verdict('failed', review.missing) : verdict('passed', review.roles));

	const power =
		review && ('blocked' in review ? verdict('failed', review.blocked) : budget(review));

	return [
		{
			label: 'PD roles for laptop charging and USB host operation',
			points: 4,
			severity: 'major',
			...(policy ?? unknown)
		},
		{
			label: 'Voltage selection and cable current controls',
			points: 5,
			...(review ? controls(review) : unknown)
		},
		{
			label: 'PD offer accounts for input authorization and local loads',
			points: 3,
			...(review ? headroom(review) : unknown)
		},
		{
			label: '100 W laptop budget with a compatible charger',
			points: 2,
			required: true,
			...(power ?? unknown)
		}
	];
}
