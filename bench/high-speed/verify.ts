import { Schema } from 'effect';

const Positive = Schema.Int.check(Schema.isGreaterThan(0));
const Distance = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

// Connector contact, planar µm, paired µm, traversed µm per via.
const Leg = Schema.Tuple([Schema.NonEmptyString, Positive, Distance, Schema.Array(Positive)]);
const Pair = Schema.Struct({ path: Schema.NonEmptyString, p: Leg, n: Leg });

const Load = Schema.Struct({
	port: Schema.NonEmptyString,
	mA: Positive,
	min_mV: Positive,
	max_mV: Positive
});

export const Measurements = Schema.Struct({
	pairs: Schema.Array(Pair),
	loads: Schema.Array(Load),
	peakInput_mA: Positive
});

const upstream = {
	'host.tx1': ['A2', 'A3'],
	'host.rx1': ['B11', 'B10'],
	'host.usb2a': ['A6', 'A7'],
	'host.tx2': ['B2', 'B3'],
	'host.rx2': ['A11', 'A10'],
	'host.usb2b': ['B6', 'B7']
};

function downstream(port: string) {
	return {
		[`${port}.tx`]: ['9', '8'],
		[`${port}.rx`]: ['6', '5'],
		[`${port}.usb2`]: ['3', '2']
	};
}

const limits = {
	'usb-nvme': {
		pins: {
			...upstream,
			'ssd.pet0': ['49', '47'],
			'ssd.per0': ['43', '41'],
			'ssd.refclk': ['55', '53']
		},
		ports: ['ssd'],
		mA: 2500,
		min_mV: 3135,
		max_mV: 3465
	},
	'pd-hub': {
		pins: { ...upstream, ...downstream('cam1'), ...downstream('cam2') },
		ports: ['cam1', 'cam2'],
		mA: 900,
		min_mV: 4750,
		max_mV: 5250
	}
};

function length([, planar, , vias]: typeof Leg.Type) {
	return vias.reduce((total, travel) => total + travel, planar);
}

export function verify(task: keyof typeof limits, report: typeof Measurements.Type) {
	const spec = limits[task];
	const paths = new Map(Object.entries(spec.pins));
	const ports = new Set(spec.ports);
	const issues: string[] = [];

	for (const { path, p, n } of report.pairs) {
		const pins = paths.get(path);

		if (!pins) {
			issues.push(`${path}: unexpected or duplicate path`);
			continue;
		}

		paths.delete(path);

		if (p[0] !== pins[0] || n[0] !== pins[1]) {
			issues.push(`${path}: expected P/N ${pins.join('/')}`);
		}

		for (const [pin, planar, paired] of [p, n]) {
			if (paired > planar || paired * 5 < planar * 4) {
				issues.push(`${path}.${pin}: paired ${paired}/${planar} µm`);
			}
		}

		if (p[3].length !== n[3].length || p[3].length > 4) {
			issues.push(`${path}: via counts ${p[3].length}/${n[3].length}`);
		}

		const skew = Math.abs(length(p) - length(n));
		const max = path.includes('.usb2') ? 1000 : 250;

		if (skew > max) issues.push(`${path}: skew ${skew} µm exceeds ${max} µm`);
	}

	for (const path of paths.keys()) issues.push(`${path}: missing path`);

	for (const { port, mA, min_mV, max_mV } of report.loads) {
		if (!ports.delete(port)) issues.push(`${port}: unexpected or duplicate load`);

		if (mA !== spec.mA) issues.push(`${port}: expected ${spec.mA} mA, got ${mA} mA`);

		if (min_mV > max_mV || min_mV < spec.min_mV || max_mV > spec.max_mV) {
			issues.push(`${port}: invalid range ${min_mV}–${max_mV} mV`);
		}
	}

	for (const port of ports) issues.push(`${port}: missing load`);

	if (report.peakInput_mA > 3000) issues.push(`input: ${report.peakInput_mA} mA exceeds 3000 mA`);

	return { pass: issues.length === 0, issues };
}
