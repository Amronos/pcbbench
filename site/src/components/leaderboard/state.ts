import type { LeaderboardData } from '../../data/leaderboard';
import { hours, usd } from '../../data/format';
import { isOfficialMix, type Weights } from './score';

export const METRICS = {
	costUsd: {
		label: 'AI cost',
		title: "The run's API cost at market prices, including subagents",
		format: usd
	},
	minutes: {
		label: 'Time',
		title: 'Wall-clock time of the run',
		format: hours
	}
} satisfies Record<string, Metric>;

type Metric = {
	label: string;
	title: string;
	format: (value: number) => string;
};

export type MetricKey = keyof typeof METRICS;

export const METRIC_KEYS = ['costUsd', 'minutes'] as const satisfies ReadonlyArray<MetricKey>;

export const SORT_KEYS = ['score', 'model', 'harness', ...METRIC_KEYS] as const;

export type SortKey = (typeof SORT_KEYS)[number];

export const descendingFirst = (key: SortKey) => key === 'score';

export const RUBRICS = ['v1', 'v2'] as const;

export type Rubric = (typeof RUBRICS)[number];

export type State = {
	task: string | null;
	rubric: Rubric;
	harnesses: ReadonlyArray<string>;
	models: ReadonlyArray<string>;
	weights: Weights;
	sort: SortKey;
	descending: boolean;
};

export const defaultState = (data: LeaderboardData): State => ({
	task: null,
	rubric: 'v1',
	harnesses: [],
	models: [],
	weights: data.groups.map((group) => group.points),
	sort: 'score',
	descending: true
});

const pick = <T extends string>(options: ReadonlyArray<T>, value: string | null) =>
	options.find((option) => option === value);

const known = (values: ReadonlyArray<string>, ids: ReadonlyArray<string>) =>
	values.filter((value) => ids.includes(value));

export const MAX_WEIGHT = 50;

export const CIRCUIT_FIRST = {
	designReview: 15,
	circuitChecks: 35,
	layoutChecks: 25,
	orderable: 20,
	partsData: 5
};

function parseWeights(value: string | null, count: number) {
	const weights = (value ?? '').split('-').map(Number);

	const valid = weights.every(
		(weight) => Number.isInteger(weight) && weight >= 0 && weight <= MAX_WEIGHT
	);

	return valid && weights.length === count && weights.some(Boolean) ? weights : null;
}

export function lookup(data: LeaderboardData) {
	const findModel = (id: string) => data.models.find((model) => model.id === id);

	return {
		harness: (id: string) => data.harnesses.find((harness) => harness.id === id)?.name ?? id,
		model: (id: string) => findModel(id)?.name ?? id
	};
}

export function parseState(search: string, data: LeaderboardData): State {
	const params = new URLSearchParams(search);
	const defaults = defaultState(data);
	const sort = pick(SORT_KEYS, params.get('sort')) ?? defaults.sort;
	const order = params.get('order');

	const requested = params.get('task') ?? (params.has('mix') ? 'rp2350-devboard' : null);
	const task = data.tasks.find((option) => option.id === requested)?.id ?? null;
	const rubric = pick(RUBRICS, params.get('rubric')) ?? defaults.rubric;

	return {
		task,
		rubric,
		harnesses: known(
			params.getAll('harness'),
			data.harnesses.map((harness) => harness.id)
		),
		models: known(
			params.getAll('model'),
			data.models.map((model) => model.id)
		),
		weights:
			task === 'rp2350-devboard' && rubric === 'v1'
				? (parseWeights(params.get('mix'), data.groups.length) ?? defaults.weights)
				: defaults.weights,
		sort,
		descending: order ? order === 'desc' : descendingFirst(sort)
	};
}

// Only values that differ from the defaults go in the URL.
export function stateQuery(state: State, data: LeaderboardData) {
	const defaults = defaultState(data);
	const params = new URLSearchParams();

	if (state.task) params.set('task', state.task);

	if (state.rubric !== defaults.rubric) params.set('rubric', state.rubric);

	for (const harness of state.harnesses) params.append('harness', harness);

	for (const model of state.models) params.append('model', model);

	if (!isOfficialMix(state.weights, data.groups)) params.set('mix', state.weights.join('-'));

	if (state.sort !== defaults.sort) params.set('sort', state.sort);

	if (state.descending !== descendingFirst(state.sort))
		params.set('order', state.descending ? 'desc' : 'asc');

	return params.toString();
}
