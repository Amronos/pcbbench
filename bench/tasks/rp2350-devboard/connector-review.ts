import type { ConnectorReview } from '../../checks.ts';

const clear: ConnectorReview = { blocked: [] };

// Checked in each run's renders. Add an entry for every new run.
export const CONNECTOR_REVIEW = new Map([
	['rp2350-devboard/backplane--opus-5.6', clear],
	['rp2350-devboard/backplane--gpt-6.3-astra', clear],
	['rp2350-devboard/codex--gpt-6.3-astra', clear],
	['rp2350-devboard/claude-code--opus-5.6', clear],
	['rp2350-devboard/sprocket--opus-5.6', clear],
	['rp2350-devboard/sprocket--gpt-6.3-astra', clear]
]);
