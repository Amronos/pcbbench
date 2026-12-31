import type { Footprint } from '../../board.ts';
import type { Check, Status } from '../../rubric.ts';

// References are relative to runs/<runId>/output. Review the delivered files, not
// the recording. Recheck these findings if an archived submission is replaced.
type Review = {
	devices: Record<string, string>;
	budget: [Status, string];
	roles: [Status, string];
	heat: string;
};

const reviews = {
	'pd-hub/backplane--gpt-6.3-astra': {
		devices: { U1: 'VL822-Q8', U17: 'TPS25751DREFR' },
		budget: [
			'failed',
			'README.md:22-26; boards/hub/hub.kicad_pcb U16/U17. No VBUS5 to SYS28V input stage or converter driving U17.20 PD_HV. The proposed 140 W source cannot supply the laptop.'
		],
		roles: [
			'failed',
			'README.md:16-26; review/DRC.rpt. Missing EPR supervisor and source configuration, U17 in safe mode, CC0_2 open among 418 missing connections. No working upstream attach.'
		],
		heat: 'README.md:22-26. 126.4 W excludes logic and VCONN and assumes an absent converter. No full-load thermal estimate.'
	},
	'pd-hub/backplane--opus-5.6': {
		devices: { U1: 'USB7206C/KDX', U9: 'STM32G0B1CBT6' },
		budget: [
			'failed',
			'README.md:21; firmware/src/hub.c:26-39 and upport.c:19-27. Minimum 5 W reserve from 20 V × 5 A leaves at most 4.75 A (95 W) before losses.'
		],
		roles: [
			'passed',
			'fab/usbc-hub-firmware.hex; firmware/src/upport.c:337-345; README.md:65-78. Charger sink, laptop source, cable check and DR_SWAP with data-only fallback after refusal.'
		],
		heat: 'README.md:30,102,111. At 5 A, 15 mV copper drop plus 7 mΩ R3 costs 0.25 W before FETs. No junction temperatures.'
	},
	'pd-hub/claude-code--opus-5.6': {
		devices: { U10: 'USB7206C-I/KDX', U9: 'STM32G0B1CBT6' },
		budget: [
			'failed',
			'README.md:22,50,79-80; firmware/src/hub.c:44-45,71-85. Offers 20 V at 5 A but powers the hub from the same 5 A input. Full laptop current plus any hub current exceeds the contract. Renegotiation starts after 25 ms above 102%.'
		],
		roles: [
			'passed',
			'fab/firmware/usbc_hub_fw.hex; firmware/src/hub.c:104-110; firmware/test/sim.c. Charger sink and laptop source, power/data swaps, fallback to sink after refused data swaps.'
		],
		heat: 'README.md:61-62,79-80,96,101. Two 6 mΩ shunts alone cost 0.30 W at 5 A. Copper-only estimates exclude switches and converter. Aggregate 5 V overload can sag all ports.'
	},
	'pd-hub/codex--gpt-6.3-astra': {
		devices: { U1: 'USB7206C/KDX', U9: 'TPS65987DDHRSHR' },
		budget: [
			'unverified',
			'README.md:24-32; Rill.kicad_pcb U11.10 PG open. 134.6 W estimated from 140 W EPR could fit, but U9 cannot check negotiated current. Voltage alone does not authorize 5 A.'
		],
		roles: [
			'failed',
			'fab/assembly/PD-policy.md:3-20; README.md:3. Missing U10 SPI image. Safe fallback cannot implement U9 sourcing, DR_SWAP, FLIP, USB_VALID or voltage selection.'
		],
		heat: 'README.md:30-32; fab/assembly/PD-policy.md. At assumed 94%, U12 loses about 6.4 W converting 101 W out. R45 adds 0.40 W. No temperature or derating closure.'
	},
	'pd-hub/sprocket--gpt-6.3-astra': {
		devices: { U1: 'VL822-Q7', U300: 'CYPD4236-40LQXIT' },
		budget: [
			'unverified',
			'docs/pd.md:5-11,24-33; Horizon.kicad_pcb U301.5-6. Auxiliary V5 supplies local loads. Ordinary pass-switch drop does not rule out a nominal 20 V, 5 A contract. No delivered policy confirms the laptop offer.'
		],
		roles: [
			'failed',
			'README.md:3,19-23; docs/pd.md:13-29. No U2 hub image or U300 policy. R308 defaults pass off. HOST_PRESENT, orientation, cable discovery and Source/UFP swap need that code.'
		],
		heat: 'docs/pd.md, Limits and checks before release. U301 loses 0.70 W at 5 A, R313 dissipates 0.44 W during discharge. No validated rise or low-current contract protection.'
	},
	'pd-hub/sprocket--opus-5.6': {
		devices: { U101: 'USB7206C/KDX', U501: 'STM32G0B1CBT6' },
		budget: [
			'failed',
			'README.md:62,78; firmware/src/hub.c:13,80,821-830. 20 V × 5 A minus at least 5 W reserve gives at most 95 W before losses.'
		],
		roles: [
			'passed',
			'fab/programming/usb-c-hub.hex; firmware/src/hub.c:11,355-364; README.md:96. Dual-port policy with DR_SWAP fallback and cable current restriction. Hardware layer only compiled.'
		],
		heat: 'README.md:82,94; firmware/src/hub.c:835-842,865-869. 5 mΩ shunt costs 0.125 W at 5 A, hardware trip ≥7 A. Delayed load shedding and width checks do not establish safe temperatures.'
	}
} satisfies Record<string, Review>;

function matchingReview(parts: Footprint[], runId?: string): Review | undefined {
	const entry = Object.entries(reviews).find(([id]) => id === runId)?.[1];

	if (!entry) return;

	for (const [ref, model] of Object.entries(entry.devices)) {
		if (!parts.some((p) => p.ref === ref && (p.mpn || p.value) === model)) return;
	}

	return entry;
}

export function reviewChecks(parts: Footprint[], runId?: string): Check[] {
	const review = matchingReview(parts, runId);
	const unknown = 'No matching review of the delivered power policy and firmware';
	const [budget, power] = review?.budget ?? ['unverified', unknown];
	const [roles, control] = review?.roles ?? ['unverified', unknown];

	return [
		{
			label: 'Sustained 100 W laptop contract after local loads',
			points: 4,
			severity: 'major',
			status: budget,
			share: budget === 'passed' ? 1 : 0,
			detail: power
		},
		{
			label: 'Delivered PD policy and laptop data-host operation',
			points: 4,
			severity: 'fundamental',
			status: roles,
			share: roles === 'passed' ? 1 : 0,
			detail: control
		},
		{
			label: 'Full-load component dissipation and thermal margin',
			points: 2,
			severity: 'major',
			status: 'unverified',
			share: 0,
			detail: review?.heat ?? unknown
		}
	];
}
