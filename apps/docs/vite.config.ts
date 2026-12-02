import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { svedocsPreprocess, svedocsSvelteExtensions } from 'svedocs/svelte';
import { svedocs } from 'svedocs/vite';
import { defineConfig } from 'vite';
import config from './svedocs.config.ts';

export default defineConfig({
  plugins: [
    svedocs({
      config,
      components: { Playground: '#lib/Playground.svelte' },
      theme: {
        components: {
          Header: '#lib/SiteHeader.svelte',
          Footer: '#lib/SiteFooter.svelte',
          Sidebar: '#lib/GuideSidebar.svelte',
          Toc: '#lib/ArticleOutline.svelte',
        },
      },
    }),
    tailwindcss(),
    sveltekit({
      adapter: adapter(),
      preprocess: [vitePreprocess(), svedocsPreprocess()],
      extensions: [...svedocsSvelteExtensions],
      paths: { origin: config.site?.url, relative: false },
    }),
  ],
  server: { host: '127.0.0.1', port: 4174 },
  preview: { host: '127.0.0.1', port: 4174 },
});
