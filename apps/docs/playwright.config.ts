import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4274';

export default defineConfig({
  testDir: './tests',
  outputDir: '.svelte-kit/browser-tests',
  use: { baseURL, reducedMotion: 'reduce' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: 'pnpm exec vite preview --port 4274 --strictPort --bypass-lock',
    url: baseURL,
  },
});
