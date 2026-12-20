import type { LeaderboardData } from '../../data/leaderboard';
import styles from './Leaderboard.module.css';
import type { Weights } from './score';
import { CIRCUIT_FIRST, MAX_WEIGHT } from './state';

type Props = {
	groups: LeaderboardData['groups'];
	weights: Weights;
	changed: boolean;
	onChange: (weights: Weights) => void;
	onReset: () => void;
};

export default function Mix({ groups, weights, changed, onChange, onReset }: Props) {
	const total = weights.reduce((sum, weight) => sum + weight, 0);

	return (
		<div class={styles.mixBody}>
			<p class={styles.mixHelp}>
				Adjust each group's share of 100 points. Reports and comparisons always show the{' '}
				<a href="/method#score">official score</a>.
			</p>
			<ul class={styles.weights}>
				{groups.map((group, index) => {
					const weight = weights[index];

					return (
						<li key={group.id} style={{ '--color': `var(--${group.id})` }}>
							<label for={`weight-${group.id}`}>
								<span class={styles.swatch} aria-hidden="true" />
								{group.label}
							</label>
							<input
								id={`weight-${group.id}`}
								type="range"
								min={weight === total ? 1 : 0}
								max={MAX_WEIGHT}
								step={1}
								value={weight}
								aria-valuetext={`${weight}, ${share(weight, total)} of the score`}
								onInput={(event) =>
									onChange(weights.with(index, Number(event.currentTarget.value)))
								}
							/>
							<output for={`weight-${group.id}`} class={styles.share}>
								{share(weight, total)}
							</output>
						</li>
					);
				})}
			</ul>
			<div class={styles.toolbar}>
				<button type="button" disabled={!changed} onClick={onReset}>
					Official weights
				</button>
				<button type="button" onClick={() => onChange(groups.map(({ id }) => CIRCUIT_FIRST[id]))}>
					Try circuit-first weights
				</button>
			</div>
		</div>
	);
}

const share = (weight: number, total: number) =>
	`${total ? Math.round((weight / total) * 100) : 0}%`;
