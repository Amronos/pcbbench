import { useEffect, useState } from 'preact/hooks';
import type { LeaderboardData, LeaderboardEntry } from '../../data/leaderboard';
import styles from './Leaderboard.module.css';
import { DEFAULT_STATE, parseState, stateQuery, type State } from './state';
import Table, { Averages } from './Table';

export default function Leaderboard({ data }: { data: LeaderboardData }) {
	const [urlState, setState] = useState<State | null>(null);
	const state = urlState ?? DEFAULT_STATE;
	const [copied, setCopied] = useState(false);
	const [filtersOpen, setFiltersOpen] = useState(false);
	const update = (change: Partial<State>) => setState({ ...state, ...change });

	// The server renders the defaults, so the URL is read once the page is live.
	useEffect(() => {
		setState(parseState(window.location.search, data));
	}, [data]);

	useEffect(() => {
		if (!urlState) return;

		const url = new URL(window.location.href);
		url.search = stateQuery(urlState);
		window.history.replaceState(window.history.state, '', url);
	}, [urlState]);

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

	async function copyLink() {
		const link = window.location.href;

		try {
			await navigator.clipboard.writeText(link);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 2000);
		} catch {
			window.prompt('Copy this link', link);
		}
	}

	return (
		<div class={styles.leaderboard}>
			<div class={styles.controls}>
				<div class={styles.views} role="group" aria-label="Leaderboard view">
					<button type="button" aria-pressed={!state.task} onClick={() => selectTask(null)}>
						Overall scores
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
					{state.task === 'rp2350-devboard' && <a href="/compare">Compare boards →</a>}
				</div>
			</div>

			{filtersOpen && (
				<div class={styles.filters}>
					{harnesses.length > 1 && (
						<Chips
							label="Tool"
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
			) : !state.task ? (
				<Averages data={data} entries={shown} />
			) : (
				<Table
					data={data}
					rows={shown}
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
