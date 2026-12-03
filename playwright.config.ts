// The tests of the page itself (e2e/): a real browser clicks and types, and
// checks what the page shows. They need nothing outside this repo: every
// request the page makes to the outside is answered by a stand-in (e2e/page.ts).
import { defineConfig, devices } from '@playwright/test';
import { RECEIVER } from './e2e/addresses';

const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${PORT}/`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1500, height: 950 } } }],
  // The site is built with sign-in and sending on, into its own folder, and served from there.
  webServer: {
    command: `vite build --outDir dist-page-tests --emptyOutDir && vite preview --outDir dist-page-tests --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    env: { VITE_RECEIVER_URL: RECEIVER },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
