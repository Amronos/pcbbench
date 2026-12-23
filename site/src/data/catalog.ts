import { BACKPLANE_CLI, type Harness, type ModelId } from '@pcbbench/bench/runs';

type HarnessInfo = { name: string; url: string; about: (model: ModelId) => string };

export const HARNESSES: Record<Harness, HarnessInfo> = {
	'codex-desktop': {
		name: 'Codex desktop',
		url: 'https://openai.com/codex/',
		about: () => 'Codex in the ChatGPT desktop app, with computer use'
	},
	backplane: {
		name: 'Backplane',
		url: 'https://backplaneworks.com/',
		about: (model) =>
			`Backplane hub driving ${BACKPLANE_CLI[model] === 'claude' ? 'Claude Code' : 'Codex CLI'}`
	},
	sprocket: {
		name: 'Sprocket',
		url: 'https://usesprocket.dev/',
		about: () => 'Sprocket CLI with its KiCad connector'
	}
};

export const MODELS: Record<ModelId, { name: string; maker: string }> = {
	'opus-5.6': { name: 'Opus 5.6', maker: 'Anthropic' },
	'opus-5.5': { name: 'Opus 5.5', maker: 'Anthropic' },
	'gpt-6.3-astra': { name: 'GPT-6.3 Astra', maker: 'OpenAI' }
};

export const MACHINES = { mac: 'EC2 Mac (mac2-m2)', linux: 'EC2 Ubuntu (c7i.2xlarge)' } as const;
