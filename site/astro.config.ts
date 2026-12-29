import preact from '@astrojs/preact';
import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
	site: 'https://pcbbench.dev',
	integrations: [preact()],
	fonts: [
		{
			provider: fontProviders.local(),
			name: 'Osifont',
			cssVariable: '--font-iso',
			fallbacks: ['sans-serif'],
			options: {
				variants: [{ src: ['./src/assets/fonts/osifont.woff2'], weight: 'normal', style: 'normal' }]
			}
		},
		{
			provider: fontProviders.fontsource(),
			name: 'Atkinson Hyperlegible Next',
			cssVariable: '--font-body',
			weights: ['200 800'],
			styles: ['normal', 'italic'],
			subsets: ['latin'],
			fallbacks: ['sans-serif']
		}
	]
});
