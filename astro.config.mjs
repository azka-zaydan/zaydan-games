import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import serviceWorker from './integrations/service-worker';

export default defineConfig({
  site: 'https://games.zaydan.tech',
  trailingSlash: 'always',
  integrations: [svelte(), serviceWorker()],
  vite: {
    plugins: [tailwindcss()],
  },
});
