export const tasks = [
	{
		id: 'rp2350-devboard',
		name: 'RP2350 dev board',
		prompt: 'bench/tasks/rp2350-devboard/prompt.md',
		summary:
			'Design a wireless development board with USB-C, LiPo charging, microSD, Qwiic and an RGB LED for assembly at PCBWay.'
	},
	{
		id: 'usb-nvme',
		name: 'USB-C to NVMe adapter',
		prompt: 'bench/tasks/usb-nvme/prompt.md',
		summary: 'Design a 10 Gb/s USB-C adapter for M.2 NVMe SSDs, powered from the USB port.'
	},
	{
		id: 'pd-hub',
		name: 'USB-C Power Delivery hub',
		prompt: 'bench/tasks/pd-hub/prompt.md',
		summary:
			'Design a 10 Gb/s USB-C hub that charges the laptop through its upstream port from a Power Delivery charger.'
	}
] as const;
