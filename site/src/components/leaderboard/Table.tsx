import { FUNCTIONAL, percent } from '../../data/format';
import type { LeaderboardData, LeaderboardEntry } from '../../data/leaderboard';
import styles from './Leaderboard.module.css';
import { byScore, pairAverages, shown } from './score';
import { METRICS, descendingFirst, lookup, type SortKey } from './state';

const reportUrl = (id: string) => `/runs/${id}`;

function Result({ entry }: { entry: LeaderboardEntry }) {
	return (
		<span class={styles.result}>
			<span data-functional={entry.functional}>{FUNCTIONAL[entry.functional]}</span>
			{entry.limit < 100 && ` · ${shown(entry.rawScore)} raw × ${entry.limit}%`}
			{` · ${percent(entry.coverage * 100)} coverage`}
		</span>
	);
}

function PairResult({ pair }: { pair: ReturnType<typeof pairAverages<LeaderboardEntry>>[number] }) {
	if (pair.boards.length === 1) return <Result entry={pair.boards[0]} />;

	const groups = Map.groupBy(pair.boards, (entry) => entry.functional);

	return (
		<span class={styles.result}>
			{[...groups].map(([status, runs]) => (
				<span key={status} data-functional={status}>
					{FUNCTIONAL[status]}: {runs.length}
					{' · '}
				</span>
			))}
			{shown(pair.rawScore)} raw · {percent(pair.coverage * 100)} coverage
		</span>
	);
}

type Props = {
	data: LeaderboardData;
	rows: ReadonlyArray<LeaderboardEntry>;
	sort: SortKey;
	descending: boolean;
	onSort: (sort: SortKey, descending: boolean) => void;
};

export default function Table({ data, rows, sort, descending, onSort }: Props) {
	const { harness, model } = lookup(data);
	const attempts = rows.some((row) => row.attempt > 1);
	const efforts = new Set(rows.map((row) => row.effort));

	const compare = (a: LeaderboardEntry, b: LeaderboardEntry) => {
		if (sort === 'model') return model(a.model).localeCompare(model(b.model));

		if (sort === 'harness') return harness(a.harness).localeCompare(harness(b.harness));

		const left = a[sort];
		const right = b[sort];

		if (left === right) return 0;

		if (left === null) return descending ? -1 : 1;

		if (right === null) return descending ? 1 : -1;

		return left - right;
	};

	const sorted = rows.toSorted((a, b) => (descending ? -1 : 1) * compare(a, b) || byScore(a, b));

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
						{header('score', 'Score / 100', styles.scoreCol)}
						{METRICS.map(({ key, label, title }) => header(key, label, styles.num, title))}
					</tr>
				</thead>
				<tbody>
					{sorted.map((row) => {
						const { rank } = row;

						return (
							<tr key={row.runId} class={styles.row} data-leader={rank === 1}>
								<td class={styles.rank}>{rank}</td>
								<th scope="row" class={styles.who}>
									<a class={styles.modelName} href={reportUrl(row.runId)}>
										<img src={row.thumbnail} alt="" width="72" height="48" />
										{model(row.model)}
										<span class="visually-hidden">
											{' '}
											in {harness(row.harness)}, {row.effort} reasoning, attempt {row.attempt}
										</span>
									</a>
									<span class={`${styles.meta} ${styles.harnessInline}`}>
										{harness(row.harness)}
									</span>
									{(attempts || efforts.size > 1) && (
										<span class={styles.meta}>
											{row.effort} · attempt {row.attempt}
										</span>
									)}
								</th>
								<td class={styles.harnessCol}>{harness(row.harness)}</td>
								<td class={styles.scoreCol}>
									<Score score={row.score} />
									<Result entry={row} />
								</td>
								{METRICS.map(({ key, format }) => (
									<td key={key} class={styles.num}>
										{row[key] === null ? '–' : format(row[key])}
									</td>
								))}
							</tr>
						);
					})}
				</tbody>
			</table>
			<p class={styles.columnsNote}>
				{efforts.size === 1 && `All boards shown used ${rows[0].effort} reasoning. `}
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
	const pairs = pairAverages(entries).sort(byScore);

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
			<ol aria-label="Average scores out of 100">
				{pairs.map((pair) => {
					const score = shown(pair.score);
					const board = pair.boards[0];
					const single = pair.boards.length === 1;

					const content = (
						<>
							<span class={styles.identity}>
								<img src={board.thumbnail} width="88" height="54" alt="" />
								<span>
									<strong>{model(pair.model)}</strong>
									<span>{harness(pair.harness)}</span>
									{data.tasks.length > 1 && (
										<small>
											{pair.scoredTasks} of {data.tasks.length} tasks scored
										</small>
									)}
								</span>
							</span>
							<span class={styles.summary}>
								<span class={styles.track} aria-hidden="true">
									<span style={{ width: `${pair.score}%` }} />
								</span>
								<PairResult pair={pair} />
							</span>
							<strong class={styles.average}>{score}</strong>
						</>
					);

					return (
						<li key={pair.key} data-leader={score === shown(pairs[0].score)}>
							{single ? (
								<a class={styles.pair} href={reportUrl(board.runId)}>
									{content}
								</a>
							) : (
								<details>
									<summary class={styles.pair}>{content}</summary>
									{pair.boards.map((entry) => (
										<a class={styles.report} key={entry.runId} href={reportUrl(entry.runId)}>
											{data.tasks.find(({ id }) => id === entry.task)?.name}, {entry.effort}{' '}
											reasoning, attempt {entry.attempt}: {shown(entry.score)}
											<Result entry={entry} />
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
			<span class={styles.scoreNum}>{shown(score)}</span>
			<span class={styles.bar} aria-hidden="true">
				<span style={{ width: `${score}%` }} />
			</span>
		</span>
	);
}
