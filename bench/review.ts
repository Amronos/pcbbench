import { createHash } from 'node:crypto';
import type { Board } from './board.ts';

// Ignore run metadata and round computed geometry to KiCad's nanometre resolution.
export function fingerprint({ parts, footprints, copperLayers, copper, edges }: Board) {
	const data = JSON.stringify([parts, footprints, copperLayers, copper, edges], (_, value) =>
		Number.isFinite(value) ? Math.round(value * 1e6) : value
	);

	return createHash('sha256').update(data).digest('hex');
}
