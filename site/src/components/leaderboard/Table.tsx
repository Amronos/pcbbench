import type { LeaderboardData, LeaderboardEntry } from '../../data/leaderboard';
import styles from './Leaderboard.module.css';
import { pairAverages } from './score';
import { METRIC_KEYS, METRICS, descendingFirst, lookup, type Rubric, type SortKey } from './state';

const reportUrl = (id: string, rubric: Rubric) => `/runs/${id}${rubric === 'v2' ? '#v2' : ''}`;

type Props = {
	data: LeaderboardData;
	rows: ReadonlyArray<LeaderboardEntry>;
	rubric: Rubric;
	positions: Map<string, number>;
	officialRanks: Map<string, number> | null;
	sort: SortKey;
	descending: boolean;
	onSort: (sort: SortKey, descending: boolean) => void;
};

export default function Table({
	data,
	rows,
	rubric,
	positions,
	officialRanks,
	sort,
	descending,
	onSort
}: Props) {
	const { harness, model } = lookup(data);
	const attempts = rows.some((row) => row.attempt > 1);
	const efforts = new Set(rows.map((row) => row.reasoning));

	const compare = (a: LeaderboardEntry, b: LeaderboardEntry) => {
		if (sort === 'model') return model(a.model).localeCompare(model(b.model));

		if (sort === 'harness') return harness(a.harness).localeCompare(harness(b.harness));

		return a[sort] - b[sort];
	};

	const sorted = rows.toSorted(
		(a, b) => (descending ? -1 : 1) * compare(a, b) || b.score - a.score
	);

	const header = (key: SortKey, label: string, className?: string, title?: string) => {
		const active = sort === key;

		return (
			<th
				scope="col"
				class={className}
				aria-sort={active ? (descending ? 'descending' : 'ascending') : undefined}
			>
				<button
					type="button"
					class={styles.sortButton}
					title={title}
					onClick={() => onSort(key, active ? !descending : descendingFirst(key))}
				>
					{label}
					<span class={styles.sortMark} aria-hidden="true">
						{active ? (descending ? '↓' : '↑') : ''}
					</span>
				</button>
			</th>
		);
	};

	return (
		<div class={styles.tableWrap}>
			<table class={styles.table}>
				<thead>
					<tr>
						<th scope="col" class={styles.rank}>
							#
						</th>
						{header('model', 'Model')}
						{header('harness', 'Harness', styles.harnessCol)}
						{header(
							'score',
							rubric === 'v2' ? 'v2 / 100' : officialRanks ? 'Custom / 100' : 'Score / 100',
							styles.scoreCol
						)}
						{METRIC_KEYS.map((key) =>
							header(key, METRICS[key].label, styles.num, METRICS[key].title)
						)}
					</tr>
				</thead>
				<tbody>
					{sorted.map((row) => {
						const rank = positions.get(row.runId) ?? 0;
						const move = (officialRanks?.get(row.runId) ?? rank) - rank;

						return (
							<tr key={row.runId} class={styles.row} data-leader={rank === 1}>
								<td class={styles.rank}>
									{rank}
									{move !== 0 && (
										<span
											class={move > 0 ? styles.up : styles.down}
											title="Change from the official v1 rank"
										>
											{move > 0 ? '▲' : '▼'}
											{Math.abs(move)}
										</span>
									)}
								</td>
								<th scope="row" class={styles.who}>
									<a class={styles.modelName} href={reportUrl(row.runId, rubric)}>
										<img src={row.thumbnail} alt="" width="72" height="48" />
										{model(row.model)}
										<span class="visually-hidden">
											{' '}
											in {harness(row.harness)}, {row.reasoning} reasoning, attempt {row.attempt}
										</span>
									</a>
									<span class={`${styles.meta} ${styles.harnessInline}`}>
										{harness(row.harness)}
									</span>
									{(attempts || efforts.size > 1) && (
										<span class={styles.meta}>
											{row.reasoning} · attempt {row.attempt}
										</span>
									)}
								</th>
								<td class={styles.harnessCol}>{harness(row.harness)}</td>
								<td class={styles.scoreCol}>
									<Score score={row.score} />
									{rubric === 'v1' && row.failedGates.length > 0 && (
										<div class={styles.gate}>
											−{data.gatePenalty} {row.failedGates.join(', ')}
										</div>
									)}
									{rubric === 'v2' && row.v2?.cap && (
										<div class={styles.gate}>Capped at {row.v2.cap}</div>
									)}
									{rubric === 'v2' && row.v2?.flagged && (
										<div class={styles.flagged}>AI review: {row.v2.flagged}</div>
									)}
								</td>
								{METRIC_KEYS.map((key) => (
									<td key={key} class={styles.num}>
										{METRICS[key].format(row[key])}
									</td>
								))}
							</tr>
						);
					})}
				</tbody>
			</table>
			<p class={styles.columnsNote}>
				{efforts.size === 1 && `All boards shown used ${rows[0].reasoning} reasoning. `}
				<ScoringLink rubric={rubric} />
			</p>
		</div>
	);
}

const ScoringLink = ({ rubric }: { rubric: Rubric }) =>
	rubric === 'v2' ? (
		<a href="/method#v2">How rubric v2 works</a>
	) : (
		<a href="/method#score">How scoring works</a>
	);

export function Averages({
	data,
	entries,
	rubric
}: {
	data: LeaderboardData;
	entries: LeaderboardEntry[];
	rubric: Rubric;
}) {
	const { harness, model } = lookup(data);
	const pairs = pairAverages(entries).sort((a, b) => b.score - a.score);

	return (
		<div class={styles.averages}>
			<div class={styles.scale} aria-hidden="true">
				<span>Model and harness</span>
				<span class={styles.ticks}>
					{[0, 25, 50, 75, 100].map((tick) => (
						<span key={tick}>{tick}</span>
					))}
				</span>
				<span>Avg. / 100</span>
			</div>
			<ol aria-label={`Average ${rubric === 'v2' ? 'rubric v2' : 'official'} scores out of 100`}>
				{pairs.map((pair) => {
					const score = pair.score.toFixed(1);
					const board = pair.boards[0];
					const single = pair.boards.length === 1;

					const content = (
						<>
							<span class={styles.identity}>
								<img src={board.thumbnail} width="88" height="54" alt="" />
								<span>
									<strong>{model(pair.model)}</strong>
									<span>{harness(pair.harness)}</span>
									{rubric === 'v2' && pair.boards.some((entry) => entry.v2?.flagged) && (
										<small class={styles.flagged}>Pending AI findings</small>
									)}
									{data.tasks.length > 1 && (
										<small>
											{pair.tasks} of {data.tasks.length} tasks
										</small>
									)}
								</span>
							</span>
							<span class={styles.track} aria-hidden="true">
								<span style={{ width: `${pair.score}%` }} />
							</span>
							<strong class={styles.average}>{score}</strong>
						</>
					);

					return (
						<li key={pair.key} data-leader={score === pairs[0].score.toFixed(1)}>
							{single ? (
								<a class={styles.pair} href={reportUrl(board.runId, rubric)}>
									{content}
								</a>
							) : (
								<details>
									<summary class={styles.pair}>{content}</summary>
									{pair.boards.map((entry) => (
										<a
											class={styles.report}
											key={entry.runId}
											href={reportUrl(entry.runId, rubric)}
										>
											{data.tasks.find(({ id }) => id === entry.task)?.name}, {entry.reasoning}{' '}
											effort, attempt {entry.attempt}: {entry.score.toFixed(1)}
										</a>
									))}
								</details>
							)}
						</li>
					);
				})}
			</ol>
		</div>
	);
}

function Score({ score }: { score: number }) {
	return (
		<span class={styles.score}>
			<span class={styles.scoreNum}>{score.toFixed(1)}</span>
			<span class={styles.bar} aria-hidden="true">
				<span class={styles.segment} style={{ width: `${score}%` }} />
			</span>
		</span>
	);
}
