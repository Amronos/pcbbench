export const usd = (value: number | null) =>
	value === null ? '–' : value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export const tokens = (value: number | null) => {
	if (value === null) return '–';

	return value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : `${Math.round(value / 1e3)}k`;
};

export const hours = (minutes: number) => {
	const total = Math.round(minutes);
	const whole = Math.floor(total / 60);
	const rest = total % 60;

	return whole ? `${whole} h ${rest} min` : `${rest} min`;
};

export const mm = (value: number) => `${Number(value.toFixed(2))} mm`;

export const points = (value: number) => Number(value.toFixed(1)).toString();

export { points as scoreText };

export const STATUS = {
	passed: { class: 'pass', label: 'Pass' },
	failed: { class: 'fail', label: 'Fail' },
	unverified: { class: 'warn', label: 'Needs review' }
} as const;

export const FUNCTIONAL = {
	failed: 'Failed requirement',
	unverified: 'Needs review',
	passed: 'No functional penalty'
} as const;

export const percent = (value: number) => `${points(value)}%`;

export const ohms = (value: number) => (value >= 1000 ? `${points(value / 1000)}k` : `${value}`);
