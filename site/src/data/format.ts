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

export const scoreText = (score: number | null) => (score === null ? 'Unverified' : points(score));

export const STATUS = {
	passed: { class: 'pass', label: 'Pass' },
	failed: { class: 'fail', label: 'Fail' },
	unverified: { class: 'warn', label: 'Unverified' }
} as const;

type Labeled = ReadonlyArray<{ label: string }>;

// Why a board scored 0 or has no score.
export const fatalNote = ({ failed, unverified }: { failed: Labeled; unverified: Labeled }) => {
	const [prefix, checks] = failed.length ? ['Failed', failed] : ['Unverified', unverified];

	return checks.length ? `${prefix}: ${checks.map((check) => check.label).join(', ')}` : null;
};

export const percent = (value: number) => `${Number(value.toFixed(1))}%`;

export const ohms = (value: number) =>
	value >= 1000 ? `${Number((value / 1000).toFixed(1))}k` : `${value}`;
