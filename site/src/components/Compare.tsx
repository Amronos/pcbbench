import { useState } from 'preact/hooks';
import { hours, mm, usd } from '../data/format';
import type { Board } from '../data/qualification';
import styles from './Compare.module.css';

export default function Compare({ boards }: { boards: Board[] }) {
	const [pair, setPair] = useState(() => {
		for (const board of boards) {
			const match = boards.find(
				(other) =>
					other.model === board.model &&
					other.effort === board.effort &&
					other.harness !== board.harness
			);

			if (match) return [board, match];
		}

		return boards.slice(0, 2);
	});

	const [view, setView] = useState('3D');
	const views = Object.keys(pair[0].images).filter((name) => pair[1].images[name]);

	function choose(index: number, id: string) {
		const next = boards.find((board) => board.id === id);

		if (!next) return;

		if (!next.images[view]) setView('3D');
		setPair(pair.map((board, i) => (i === index ? next : board)));
	}

	return (
		<div class={styles.compare}>
			<div class={styles.tools} role="group" aria-label="View both boards">
				{views.map((name) => (
					<button
						type="button"
						key={name}
						aria-pressed={name === view}
						onClick={() => setView(name)}
					>
						{name}
					</button>
				))}
				<a href="#qualification">All {boards.length} results</a>
			</div>
			<div class={styles.pair}>
				{pair.map((board, index) => (
					<section key={index} class={styles.board}>
						<label class={styles.picker}>
							<span aria-hidden="true">{board.name}</span>
							<select
								aria-label={`Board ${index + 1}`}
								value={board.id}
								onChange={(event) => choose(index, event.currentTarget.value)}
							>
								{boards.map((item) => (
									<option key={item.id} value={item.id} disabled={item.id === pair[1 - index].id}>
										{item.name}
									</option>
								))}
							</select>
						</label>
						<a class={styles.stage} href={board.images[view]}>
							<img
								src={board.images[view]}
								alt={`${board.name}, ${view} view at full resolution`}
							/>
							<span>
								{board.boardSizeMm.width} × {board.boardSizeMm.height} mm
							</span>
						</a>
						<div class={styles.report} aria-live="polite">
							<dl>
								<div>
									<dt>AI cost</dt>
									<dd>{usd(board.costUsd)}</dd>
								</div>
								<div>
									<dt>Time</dt>
									<dd>{hours(board.minutes)}</dd>
								</div>
								<div>
									<dt>USB length Δ</dt>
									<dd>{mm(board.mismatch)}</dd>
								</div>
								<div>
									<dt>Pins near a cap</dt>
									<dd>{board.decoupling}</dd>
								</div>
							</dl>
							{board.issue && (
								<div>
									<a class={styles.issue} href={`/runs/${board.id}#${board.issue.target}`}>
										{board.issue.source}
									</a>
									<p>{board.issue.text}</p>
								</div>
							)}
							<a href={`/runs/${board.id}`}>Full report and files</a>
						</div>
					</section>
				))}
			</div>
		</div>
	);
}
