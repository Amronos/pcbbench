import { useState } from 'preact/hooks';
import { points } from '../../data/format';
import type { LeaderboardData } from '../../data/leaderboard';
import styles from './Leaderboard.module.css';
import type { ConfigRow, ScoredRun } from './score';
import { METRIC_KEYS, METRICS, descendingFirst, lookup, type SortKey } from './state';

type Props = {
	data: LeaderboardData;
	rows: ReadonlyArray<ConfigRow>;
	ranks: Map<string, number>;
	// Ranks under the official weights, shown as movement while the mix is changed.
	officialRanks: Map<string, number> | null;
	sort: SortKey;
	descending: boolean;
	onSort: (sort: SortKey, descending: boolean) => void;
	showTasks: boolean;
};

export default function Table({
	data,
	rows,
	ranks,
	officialRanks,
	sort,
	descending,
	onSort,
	showTasks
}: Props) {
	const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
	const { harness: harnessName, model: modelName, task: taskName } = lookup(data);
	const efforts = new Set(data.entries.map((entry) => entry.reasoning));

	const compare = (a: ConfigRow, b: ConfigRow) => {
		if (sort === 'model') return modelName(a.model).localeCompare(modelName(b.model));

		if (sort === 'harness') return harnessName(a.harness).localeCompare(harnessName(b.harness));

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

	const toggle = (key: string) =>
		setExpanded((current) => {
			const next = new Set(current);

			if (!next.delete(key)) next.add(key);

			return next;
		});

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
						{showTasks && header('tasks', 'Tasks', styles.num, 'Tasks this config ran')}
						{METRIC_KEYS.map((key) =>
							header(key, METRICS[key].label, styles.num, METRICS[key].title)
						)}
					</tr>
				</thead>
				<tbody>
					{sorted.map((row) => {
						const rank = ranks.get(row.key) ?? 0;
						const move = (officialRanks?.get(row.key) ?? rank) - rank;
						const onlyRun = row.runs.length === 1 ? row.runs[0] : undefined;
						const open = expanded.has(row.key);

						return [
							<tr key={row.key} class={styles.row} data-leader={rank === 1}>
								<td class={styles.rank}>
									{rank}
									{move !== 0 && (
										<span
											class={move > 0 ? styles.up : styles.down}
											title={`${Math.abs(move)} ${move > 0 ? 'up' : 'down'} from the official mix`}
										>
											{move > 0 ? '▲' : '▼'}
											{Math.abs(move)}
										</span>
									)}
								</td>
								<th scope="row" class={styles.who}>
									{onlyRun ? (
										<a class={styles.modelName} href={`/runs/${onlyRun.entry.runId}`}>
											<img src={onlyRun.entry.thumbnail} alt="" width="72" height="48" />
											{modelName(row.model)}
											<span class="visually-hidden">
												{' '}
												in {harnessName(row.harness)}, board report
											</span>
										</a>
									) : (
										<button
											type="button"
											class={styles.expand}
											aria-expanded={open}
											onClick={() => toggle(row.key)}
										>
											<span class={styles.modelName}>{modelName(row.model)}</span>
											<span class={styles.runCount}>
												{row.runs.length} runs {open ? '▴' : '▾'}
											</span>
										</button>
									)}
									{efforts.size > 1 && <span class={styles.meta}>{row.reasoning} reasoning</span>}
									<span class={`${styles.meta} ${styles.harnessInline}`}>
										{harnessName(row.harness)}
									</span>
								</th>
								<td class={styles.harnessCol}>{harnessName(row.harness)}</td>
								<td class={styles.scoreCol}>
									<ScoreBar data={data} scored={row} runs={row.runs} />
								</td>
								{showTasks && <td class={styles.num}>{row.tasks}</td>}
								{METRIC_KEYS.map((key) => (
									<td key={key} class={styles.num}>
										{METRICS[key].format(row[key])}
									</td>
								))}
							</tr>,
							...(open
								? row.runs.map((run) => {
										const { entry } = run;

										return (
											<tr key={entry.runId} class={styles.subRow}>
												<td class={styles.rank} />
												<th scope="row" class={styles.who}>
													<a href={`/runs/${entry.runId}`}>
														{taskName(entry.task)}, attempt {entry.attempt}
													</a>
												</th>
												<td class={styles.harnessCol} />
												<td class={styles.scoreCol}>
													<ScoreBar data={data} scored={run} runs={[run]} />
												</td>
												{showTasks && <td />}
												{METRIC_KEYS.map((key) => (
													<td key={key} class={styles.num}>
														{METRICS[key].format(entry[key])}
													</td>
												))}
											</tr>
										);
									})
								: [])
						];
					})}
				</tbody>
			</table>
			<p class={styles.columnsNote}>
				{rows.some((row) => row.runs.length > 1) &&
					"A row with several runs shows the mean over tasks of each task's mean. "}
				{rows.every((row) => row.runs.length === 1) && 'One submission per configuration. '}
				{efforts.size === 1 && `All runs used ${rows[0].reasoning} reasoning. `}
				<a href="/method#score">How scoring works</a>
			</p>
		</div>
	);
}

type BarProps = {
	data: LeaderboardData;
	scored: Pick<ScoredRun, 'parts' | 'raw' | 'score'>;
	runs: ReadonlyArray<ScoredRun>;
};

function ScoreBar({ data, scored: { parts, raw, score }, runs }: BarProps) {
	// Under the default mix the score is the bench's own rounded total, so tiny gaps are rounding.
	const penalty = raw - score > 0.5 ? raw - score : 0;

	const label = [
		...data.groups.map((group, index) => `${group.label} ${points(parts[index])}`),
		...(penalty ? [`minus ${points(penalty)} for a failed gate`] : [])
	].join(', ');

	return (
		<span class={styles.score}>
			<span class={styles.scoreNum}>{score.toFixed(1)}</span>
			<span class={styles.bar} role="img" aria-label={label} title={label}>
				<span class={styles.segment} style={{ width: `${score}%` }} />
			</span>
			<GateNote data={data} runs={runs} />
		</span>
	);
}

function GateNote({ data, runs }: { data: LeaderboardData; runs: ReadonlyArray<ScoredRun> }) {
	const failed = runs.filter((run) => run.entry.failedGates.length);

	if (!failed.length) return null;

	const gates = [...new Set(failed.flatMap((run) => run.entry.failedGates))].join(', ');

	return (
		<span class={styles.gate}>
			−{data.gatePenalty} {gates}
			{runs.length > 1 && ` on ${failed.length} of ${runs.length} runs`}
		</span>
	);
}
