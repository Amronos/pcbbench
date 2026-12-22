const layout = {
	mode: 'Layout',
	prompt: 'bench/tasks/layout/prompt.md'
} as const;

export const tasks = [
	{
		id: 'rp2350-devboard',
		name: 'RP2350 dev board',
		mode: 'Design',
		prompt: 'bench/tasks/rp2350-devboard/prompt.md',
		summary:
			'Design a wireless development board with USB-C, LiPo charging, microSD, Qwiic and an RGB LED for assembly at PCBWay.'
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
		summary:
			'Replace an unavailable 1.1 V regulator on an existing routed board without disturbing the rest of the design.'
	},
	{
		id: 'usb-nvme',
		name: 'USB-C to NVMe adapter',
		mode: 'Design',
		prompt: 'bench/tasks/usb-nvme/prompt.md',
		summary: 'Design a 10 Gb/s USB-C adapter for M.2 NVMe SSDs, powered from the USB port.'
	},
	{
		id: 'pd-hub',
		name: 'USB-C Power Delivery hub',
		mode: 'Design',
		prompt: 'bench/tasks/pd-hub/prompt.md',
		summary:
			'Design a 10 Gb/s USB-C hub that charges the laptop through its upstream port from a Power Delivery charger.'
	}
] as const;
