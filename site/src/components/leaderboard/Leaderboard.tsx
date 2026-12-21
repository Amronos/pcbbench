import { useEffect, useState } from 'preact/hooks';
import type { LeaderboardData, LeaderboardEntry } from '../../data/leaderboard';
import styles from './Leaderboard.module.css';
import Mix from './Mix';
import { isOfficialMix, ranks, weightedScore } from './score';
import { defaultState, parseState, stateQuery, type Rubric, type State } from './state';
import Table, { Averages } from './Table';

export default function Leaderboard({ data }: { data: LeaderboardData }) {
	const [state, setState] = useState(() => defaultState(data));
	const [loaded, setLoaded] = useState(false);
	const [copied, setCopied] = useState(false);
	const [panel, setPanel] = useState<'filters' | 'weights' | null>(null);
	const update = (change: Partial<State>) => setState((current) => ({ ...current, ...change }));
	const officialWeights = defaultState(data).weights;
	const task = data.tasks.find((option) => option.id === state.task);

	// The server renders the defaults, so the URL is read once the page is live.
	useEffect(() => {
		setState(parseState(window.location.search, data));
		setLoaded(true);
	}, [data]);

	useEffect(() => {
		if (!loaded) return;

		const query = stateQuery(state, data);

		window.history.replaceState(
			window.history.state,
			'',
			`${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
		);
	}, [state, loaded, data]);

	const inScope = data.entries.filter((entry) => !state.task || entry.task === state.task);
	const harnessIds = new Set<string>(inScope.map((entry) => entry.harness));
	const modelIds = new Set<string>(inScope.map((entry) => entry.model));
	const harnesses = data.harnesses.filter((harness) => harnessIds.has(harness.id));
	const models = data.models.filter((model) => modelIds.has(model.id));

	const matches = (entry: LeaderboardEntry) =>
		(!state.harnesses.length || state.harnesses.includes(entry.harness)) &&
		(!state.models.length || state.models.includes(entry.model));

	const mixChanged = !isOfficialMix(state.weights, data.groups);
	const v2 = state.rubric === 'v2';

	const scored = v2
		? inScope.flatMap((entry) => (entry.v2 ? [{ ...entry, score: entry.v2.score }] : []))
		: inScope;

	const rows = mixChanged
		? scored.map((entry) => ({ ...entry, score: weightedScore(entry, data, state.weights) }))
		: scored;

	const shown = rows.filter(matches);
	const filterCount = state.models.length + state.harnesses.length;

	function selectTask(id: string | null) {
		setPanel(null);
		setState({ ...defaultState(data), task: id, rubric: state.rubric });
	}

	function selectRubric(rubric: Rubric) {
		if (panel === 'weights') setPanel(null);
		update({ rubric, weights: officialWeights });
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
					<div class={styles.rubrics} role="group" aria-label="Scoring rubric">
						<button type="button" aria-pressed={!v2} onClick={() => selectRubric('v1')}>
							v1 official
						</button>
						<button type="button" aria-pressed={v2} onClick={() => selectRubric('v2')}>
							v2 preview
						</button>
					</div>
					<button
						type="button"
						aria-expanded={panel === 'filters'}
						onClick={() => setPanel(panel === 'filters' ? null : 'filters')}
					>
						Filters{filterCount > 0 && ` (${filterCount})`}
					</button>
					{task?.id === 'rp2350-devboard' && !v2 && (
						<button
							type="button"
							aria-expanded={panel === 'weights'}
							onClick={() => setPanel(panel === 'weights' ? null : 'weights')}
						>
							{mixChanged ? 'Custom weights' : 'Score weights'}
						</button>
					)}
					{(filterCount > 0 || mixChanged) && (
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

			{panel === 'filters' && (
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

			{panel === 'weights' && (
				<Mix
					groups={data.groups}
					weights={state.weights}
					changed={mixChanged}
					onChange={(weights) => update({ weights })}
					onReset={() => update({ weights: officialWeights })}
				/>
			)}

			{shown.length === 0 ? (
				<p class={styles.empty}>No boards match these filters.</p>
			) : !task ? (
				<Averages data={data} entries={shown} rubric={state.rubric} />
			) : (
				<Table
					data={data}
					rows={shown}
					rubric={state.rubric}
					positions={ranks(rows)}
					officialRanks={mixChanged || v2 ? ranks(inScope) : null}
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
