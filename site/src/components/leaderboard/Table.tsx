import type { LeaderboardData, LeaderboardEntry } from '../../data/leaderboard';
import styles from './Leaderboard.module.css';
import { pairAverages } from './score';
import { METRIC_KEYS, METRICS, descendingFirst, lookup, type SortKey } from './state';

type Props = {
	data: LeaderboardData;
	rows: ReadonlyArray<LeaderboardEntry>;
	positions: Map<string, number>;
	officialRanks: Map<string, number> | null;
	sort: SortKey;
	descending: boolean;
	onSort: (sort: SortKey, descending: boolean) => void;
};

export default function Table({
	data,
	rows,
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
						{header('score', officialRanks ? 'Custom / 100' : 'Score / 100', styles.scoreCol)}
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
											title="Change from official rank"
										>
											{move > 0 ? '▲' : '▼'}
											{Math.abs(move)}
										</span>
									)}
								</td>
								<th scope="row" class={styles.who}>
									<a class={styles.modelName} href={`/runs/${row.runId}`}>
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
									{row.failedGates.length > 0 && (
										<div class={styles.gate}>
											−{data.gatePenalty} {row.failedGates.join(', ')}
										</div>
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
				<a href="/method#score">How scoring works</a>
			</p>
		</div>
	);
}

export function Averages({
	data,
	entries
}: {
	data: LeaderboardData;
	entries: LeaderboardEntry[];
}) {
	const { harness, model } = lookup(data);
	const pairs = pairAverages(entries).sort((a, b) => b.score - a.score);

	return (
		<div class={styles.tableWrap}>
			<p class={styles.meta}>
				Each scored task counts equally.{' '}
				{data.tasks.length === 1 && `Only ${data.tasks[0].name} has scores so far.`}
			</p>
			<table class={styles.table}>
				<thead>
					<tr>
						<th scope="col">Model</th>
						<th scope="col" class={styles.harnessCol}>
							Harness
						</th>
						<th scope="col">Tasks</th>
						<th scope="col" class={styles.scoreCol}>
							Average / 100
						</th>
					</tr>
				</thead>
				<tbody>
					{pairs.map((pair) => (
						<tr key={pair.key}>
							<th scope="row">
								<strong>{model(pair.model)}</strong>
								<span class={`${styles.meta} ${styles.harnessInline}`}>
									{harness(pair.harness)}
								</span>
							</th>
							<td class={styles.harnessCol}>{harness(pair.harness)}</td>
							<td>{pair.tasks}</td>
							<td>
								<Score score={pair.score} />
							</td>
						</tr>
					))}
				</tbody>
			</table>
			<p class={styles.columnsNote}>
				We average official board scores within each task first. Tasks without a score for that pair
				are excluded.
			</p>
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
