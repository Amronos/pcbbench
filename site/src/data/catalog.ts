import { MODEL_CLI, type Harness, type ModelId } from '@pcbbench/bench/runs';

type HarnessInfo = { name: string; url: string; about: (model: ModelId) => string };

export const HARNESSES: Record<Harness, HarnessInfo> = {
	'claude-code': {
		name: 'Claude Code',
		url: 'https://claude.com/product/claude-code',
		about: () => 'Claude Code CLI with stock KiCad'
	},
	codex: {
		name: 'Codex',
		url: 'https://openai.com/codex/',
		about: () => 'Codex CLI with stock KiCad'
	},
	backplane: {
		name: 'Backplane',
		url: 'https://backplaneworks.com/',
		about: (model) =>
			`Backplane hub driving ${MODEL_CLI[model] === 'claude' ? 'Claude Code' : 'Codex CLI'}`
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

export const MACHINES = { linux: 'Google Cloud Ubuntu (e2-standard-8)' } as const;
