import { useEffect, useState } from 'preact/hooks';
import { hours, mm, points, scoreText, usd } from '../data/format';
import type { Board } from '../data/qualification';
import styles from './Compare.module.css';

export default function Compare({ boards }: { boards: Board[] }) {
	const [pair, setPair] = useState(() => boards.slice(0, 2));
	const [view, setView] = useState('3D');
	const views = Object.keys(pair[0].images).filter((name) => pair[1].images[name]);

	useEffect(() => {
		const params = new URLSearchParams(window.location.search);
		const left = boards.find((board) => board.id === params.get('left')) ?? boards[0];
		const others = boards.filter((board) => board !== left);
		const right = others.find((board) => board.id === params.get('right')) ?? others[0];

		setPair([left, right]);
	}, [boards]);

	function choose(index: number, id: string) {
		const next = boards.find((board) => board.id === id);

		if (!next) return;

		if (!next.images[view]) setView('3D');
		const selected = pair.with(index, next);
		const params = new URLSearchParams({ left: selected[0].id, right: selected[1].id });

		setPair(selected);
		window.history.replaceState(window.history.state, '', `?${params}`);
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
				<a href="/?task=rp2350-devboard">All {boards.length} scores</a>
			</div>
			<div class={styles.pair}>
				{pair.map((board, index) => (
					<section key={index} class={styles.board}>
						<label class={styles.picker}>
							<strong
								aria-label={
									board.score === null ? 'Unverified' : `Score ${points(board.score)} out of 100`
								}
							>
								{scoreText(board.score)}
								{board.score !== null && <small> / 100</small>}
							</strong>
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
									<a class={styles.issue} href={`/runs/${board.id}#order`}>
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
