import type { LeaderboardData } from '../../data/leaderboard';
import { hours, usd } from '../../data/format';

export const METRICS = [
	{
		key: 'costUsd',
		label: 'AI cost',
		title: "The run's token usage at API list prices, including subagents",
		format: usd
	},
	{
		key: 'minutes',
		label: 'Time',
		title: 'How long the agent was working',
		format: hours
	}
] as const;

const SORT_KEYS = ['score', 'model', 'harness', ...METRICS.map(({ key }) => key)] as const;

export type SortKey = (typeof SORT_KEYS)[number];

export const descendingFirst = (key: SortKey) => key === 'score';

export type State = {
	task: string | null;
	harnesses: ReadonlyArray<string>;
	models: ReadonlyArray<string>;
	sort: SortKey;
	descending: boolean;
};

export const DEFAULT_STATE: State = {
	task: null,
	harnesses: [],
	models: [],
	sort: 'score',
	descending: true
};

type Options = ReadonlyArray<{ id: string; name: string }>;

const known = (values: ReadonlyArray<string>, options: Options) =>
	values.filter((value) => options.some(({ id }) => id === value));

const nameOf = (options: Options) => (id: string) =>
	options.find((item) => item.id === id)?.name ?? id;

export function lookup(data: LeaderboardData) {
	return {
		harness: nameOf(data.harnesses),
		model: nameOf(data.models),
		task: nameOf(data.tasks)
	};
}

export function parseState(search: string, data: LeaderboardData): State {
	const params = new URLSearchParams(search);
	const sort = SORT_KEYS.find((key) => key === params.get('sort')) ?? DEFAULT_STATE.sort;
	const order = params.get('order');
	const task = data.tasks.find((option) => option.id === params.get('task'))?.id ?? null;

	return {
		task,
		harnesses: known(params.getAll('harness'), data.harnesses),
		models: known(params.getAll('model'), data.models),
		sort,
		descending: order ? order === 'desc' : descendingFirst(sort)
	};
}

// Only values that differ from the defaults go in the URL.
export function stateQuery(state: State) {
	const params = new URLSearchParams();

	if (state.task) params.set('task', state.task);

	for (const harness of state.harnesses) params.append('harness', harness);

	for (const model of state.models) params.append('model', model);

	if (state.sort !== DEFAULT_STATE.sort) params.set('sort', state.sort);

	if (state.descending !== descendingFirst(state.sort))
		params.set('order', state.descending ? 'desc' : 'asc');

	return params.toString();
}
