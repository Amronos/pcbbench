import { useEffect, useState } from 'preact/hooks';
import type { LeaderboardData, LeaderboardEntry } from '../../data/leaderboard';
import styles from './Leaderboard.module.css';
import { ranks } from './score';
import { DEFAULT_STATE, parseState, stateQuery, type State } from './state';
import Table, { Averages } from './Table';

export default function Leaderboard({ data }: { data: LeaderboardData }) {
	const [state, setState] = useState(DEFAULT_STATE);
	const [loaded, setLoaded] = useState(false);
	const [copied, setCopied] = useState(false);
	const [filtersOpen, setFiltersOpen] = useState(false);
	const update = (change: Partial<State>) => setState((current) => ({ ...current, ...change }));
	const task = data.tasks.find((option) => option.id === state.task);

	// The server renders the defaults, so the URL is read once the page is live.
	useEffect(() => {
		setState(parseState(window.location.search, data));
		setLoaded(true);
	}, [data]);

	useEffect(() => {
		if (!loaded) return;

		const query = stateQuery(state);

		window.history.replaceState(
			window.history.state,
			'',
			`${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
		);
	}, [state, loaded]);

	const inScope = data.entries.filter((entry) => !state.task || entry.task === state.task);
	const harnessIds = new Set<string>(inScope.map((entry) => entry.harness));
	const modelIds = new Set<string>(inScope.map((entry) => entry.model));
	const harnesses = data.harnesses.filter((harness) => harnessIds.has(harness.id));
	const models = data.models.filter((model) => modelIds.has(model.id));

	const matches = (entry: LeaderboardEntry) =>
		(!state.harnesses.length || state.harnesses.includes(entry.harness)) &&
		(!state.models.length || state.models.includes(entry.model));

	const shown = inScope.filter(matches);
	const filterCount = state.models.length + state.harnesses.length;

	function selectTask(id: string | null) {
		setFiltersOpen(false);
		setState({ ...DEFAULT_STATE, task: id });
	}

	const toggle = (list: ReadonlyArray<string>, id: string) =>
		list.includes(id) ? list.filter((item) => item !== id) : [...list, id];

	const copyLink = () =>
		navigator.clipboard.writeText(window.location.href).then(
			() => {
				setCopied(true);
				window.setTimeout(() => setCopied(false), 2000);
			},
			() => window.prompt('Copy this link', window.location.href)
		);

	return (
		<div class={styles.leaderboard}>
			<div class={styles.controls}>
				<div class={styles.views} role="group" aria-label="Leaderboard view">
					<button type="button" aria-pressed={!task} onClick={() => selectTask(null)}>
						Model + harness averages
					</button>
					{data.tasks.map((option) => (
						<button
							type="button"
							key={option.id}
							aria-pressed={option.id === state.task}
							onClick={() => selectTask(option.id)}
						>
							{option.name}
						</button>
					))}
				</div>
				<div class={styles.toolbar}>
					<button
						type="button"
						aria-expanded={filtersOpen}
						onClick={() => setFiltersOpen(!filtersOpen)}
					>
						Filters{filterCount > 0 && ` (${filterCount})`}
					</button>
					{filterCount > 0 && (
						<button type="button" onClick={() => selectTask(state.task)}>
							Reset
						</button>
					)}
					<button type="button" onClick={copyLink}>
						{copied ? 'Link copied' : 'Copy link'}
					</button>
					{task?.id === 'rp2350-devboard' && <a href="/compare">Compare boards →</a>}
				</div>
			</div>

			{filtersOpen && (
				<div class={styles.filters}>
					{harnesses.length > 1 && (
						<Chips
							label="Harness"
							options={harnesses}
							selected={state.harnesses}
							onToggle={(id) => update({ harnesses: toggle(state.harnesses, id) })}
						/>
					)}
					{models.length > 1 && (
						<Chips
							label="Model"
							options={models}
							selected={state.models}
							onToggle={(id) => update({ models: toggle(state.models, id) })}
						/>
					)}
				</div>
			)}

			{shown.length === 0 ? (
				<p class={styles.empty}>No boards match these filters.</p>
			) : !task ? (
				<Averages data={data} entries={shown} />
			) : (
				<Table
					data={data}
					rows={shown}
					positions={ranks(inScope)}
					sort={state.sort}
					descending={state.descending}
					onSort={(sort, descending) => update({ sort, descending })}
				/>
			)}
		</div>
	);
}

type ChipsProps = {
	label: string;
	options: ReadonlyArray<{ id: string; name: string }>;
	selected: ReadonlyArray<string>;
	onToggle: (id: string) => void;
};

function Chips({ label, options, selected, onToggle }: ChipsProps) {
	return (
		<div class={styles.chips} role="group" aria-label={`Filter by ${label.toLowerCase()}`}>
			<span class={styles.chipsLabel}>{label}</span>
			{options.map((option) => (
				<button
					key={option.id}
					type="button"
					class={styles.chip}
					aria-pressed={selected.includes(option.id)}
					onClick={() => onToggle(option.id)}
				>
					{option.name}
				</button>
			))}
		</div>
	);
}
