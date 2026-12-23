import { useState } from 'preact/hooks';
import { mm } from '../data/format';
import type { PinMap } from '../data/pins';
import styles from './PinInspector.module.css';

export default function PinInspector({ map }: { map: PinMap }) {
	const { pins, maxMm, mcu } = map;
	const [selected, select] = useState(0);
	const pin = pins[selected];
	const { target } = pin;
	const outside = pins.filter((item) => item.outside).length;

	return (
		<div class={styles.inspector}>
			<div>
				<svg
					class={styles.plot}
					viewBox={map.viewBox}
					aria-label="RP2350 power pads and nearest capacitor"
				>
					<path d={map.context} fill="#405772" />
					{target && (
						<g stroke="#ffe68c" stroke-width="0.055">
							<path d={target.pads} fill="#786334" />
							<line
								x1={pin.x}
								y1={pin.y}
								x2={target.x}
								y2={target.y}
								stroke-dasharray="0.14 0.09"
							/>
							<circle cx={target.x} cy={target.y} r="0.105" fill="#ffe68c" />
						</g>
					)}
					{pins.map((item, index) => (
						<g
							key={item.pad}
							class={styles.marker}
							transform={`translate(${item.x} ${item.y})`}
							onClick={() => select(index)}
						>
							<title>{`${mcu}.${item.pad} ${item.pin}: ${item.mm === null ? 'No match' : mm(item.mm)}`}</title>
							<circle r="0.2" fill="transparent" />
							<circle r="0.155" fill={item.outside ? '#ff887b' : '#80ddcc'} />
						</g>
					))}
					<circle
						cx={pin.x}
						cy={pin.y}
						r="0.235"
						fill="none"
						stroke="#fff"
						stroke-width="0.06"
						pointer-events="none"
					/>
				</svg>
				<p class={styles.note}>
					Top view of both sides. Pad shapes are approximate. The dashed line measures pad centers,
					not a routed trace.
				</p>
			</div>
			<div class={styles.panel}>
				<p>
					{outside} of {pins.length} power pins lack a capacitor within {mm(maxMm)}. Select a dot or
					pad number.
				</p>
				<div class={styles.picker} role="group" aria-label="Power pads, longest distance first">
					{pins.map((item, index) => (
						<button
							key={item.pad}
							type="button"
							aria-pressed={index === selected}
							onClick={() => select(index)}
							aria-label={`Pad ${item.pad}, ${item.pin}, ${item.outside ? 'outside limit' : 'within limit'}`}
						>
							<span class={item.outside ? styles.miss : styles.hit}>
								{item.outside ? '×' : '✓'}
							</span>{' '}
							{item.pad}
						</button>
					))}
				</div>
				<div class={styles.readout} aria-live="polite" aria-atomic="true">
					<h3>
						{mcu}.{pin.pad} {pin.pin} · {pin.net}
					</h3>
					{target && pin.mm !== null ? (
						<>
							<p class={pin.outside ? styles.miss : styles.hit}>
								{mm(pin.mm)} · {pin.outside ? `${mm(pin.mm - maxMm)} over limit` : 'Within limit'}
							</p>
							<p>
								From {mcu} ({map.side}) to {pin.capacitor} ({target.value}, {target.side}). The
								nearest pad is {pin.capacitor}.{target.number} on {target.net}.
							</p>
							{target.supplyPad !== target.number && (
								<p>
									The supply pad {pin.capacitor}.{target.supplyPad} is {mm(target.supplyMm)} away.
									The score uses the nearer ground pad.
								</p>
							)}
						</>
					) : (
						<p>No matching capacitor recorded on this net.</p>
					)}
				</div>
				<p class={styles.note}>
					The check accepts either pad of a capacitor between this net and ground. It does not
					verify the return path or electrical performance.
				</p>
			</div>
		</div>
	);
}
