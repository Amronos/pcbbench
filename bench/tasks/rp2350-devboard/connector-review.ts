import type { ConnectorReview } from '../../checks.ts';

const clear: ConnectorReview = { blocked: [] };

// Checked in each run's renders. Add an entry for every new run.
export const CONNECTOR_REVIEW = new Map([
	['rp2350-devboard/sprocket--opus-5.5', clear],
	['rp2350-devboard/sprocket--gpt-6.1-sol', clear],
	[
		'rp2350-devboard/codex-desktop--gpt-6.1-sol',
		{
			blocked: [
				{
					ref: 'J3',
					reason:
						'the microSD opening faces into the board, and R35-R39, C40 and C41 block the card'
				}
			]
		}
	],
	['rp2350-devboard/codex-desktop-texttocad--gpt-6.1-sol', clear],
	['rp2350-devboard/backplane--fable-5.2', clear],
	['rp2350-devboard/backplane--gpt-6.1-sol', clear],
	['rp2350-devboard/backplane--opus-5.5', clear]
]);
