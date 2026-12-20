const layout = {
	mode: 'Layout',
	prompt: 'bench/tasks/layout/prompt.md',
	guide: 'tools/layout/README.md',
	input: 'A local copy of the pinned KiCad starting kit. The kit is not redistributed.',
	acceptance:
		'Preserve the supplied circuit, anchors and rules. Refill zones, then check DRC, opens and schematic parity against the original project.'
} as const;

export const tasks = [
	{
		id: 'rp2350-devboard',
		name: 'RP2350 dev board',
		mode: 'Design',
		prompt: 'bench/tasks/rp2350-devboard/prompt.md',
		guide: 'bench/tasks/rp2350-devboard/bringup.md',
		summary:
			'Design a wireless development board with USB-C, LiPo charging, microSD, Qwiic and an RGB LED for assembly at PCBWay.',
		input:
			'An empty workspace and a brief. Substitute the selected model and effort before delivery.',
		acceptance:
			'Check the submitted circuit, layout and order package. Review major findings separately from the weighted score. Hardware testing requires a separate bring-up record.'
	},
	{
		...layout,
		id: 'buck',
		name: '5 A buck converter',
		summary:
			'Place and route a 24 V to 5 V converter on a four-layer 45 × 33 mm board. Keep the two connectors fixed.'
	},
	{
		...layout,
		id: 'iox32',
		name: '32-channel I/O expander',
		summary:
			'Fit 119 footprints on two layers in 68 × 34 mm. Preserve the four connectors and four mounting holes.'
	},
	{
		id: 'regulator-revision',
		name: 'Replace a core regulator',
		mode: 'Revision',
		prompt: 'bench/tasks/regulator-revision/prompt.md',
		guide: 'bench/tasks/regulator-revision/README.md',
		summary:
			'Replace an unavailable 1.1 V regulator on an existing routed board without disturbing the rest of the design.',
		input: 'The pinned Aster2350 Rev A project, staged without the original release files.',
		acceptance:
			'Check for unrelated edits against the pinned project. Then verify the replacement part, operating limits, new connections and assembly changes. A no-op passes preservation only.'
	},
	{
		id: 'usb-nvme',
		name: 'USB-C to NVMe adapter',
		mode: 'Design',
		prompt: 'bench/tasks/usb-nvme/prompt.md',
		guide: 'bench/tasks/usb-nvme/README.md',
		summary:
			'Design a storage adapter with high-speed USB and PCIe links, a regulated SSD supply and space for the installed module.',
		input: 'An empty workspace and the interface, mechanical and load requirements below.',
		acceptance:
			'Review the bridge circuit, paired routes, return paths, power distribution and module fit. Geometry alone cannot establish link performance.'
	},
	{
		id: 'pd-hub',
		name: 'USB-C Power Delivery hub',
		mode: 'Design',
		prompt: 'bench/tasks/pd-hub/prompt.md',
		guide: 'bench/tasks/pd-hub/README.md',
		summary: 'Design a multiport hub that handles high-speed data and simultaneous power delivery.',
		input: 'An empty workspace and the port, data and power requirements below.',
		acceptance:
			'Account for each port and the shared supply under simultaneous load. Verify port protection and routing. A clean DRC does not establish USB negotiation or thermal limits.'
	}
] as const;
