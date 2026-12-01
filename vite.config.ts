import preact from '@preact/preset-vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the built site works under any address, including
  // GitHub Pages' https://<user>.github.io/<repo>/.
  base: './',
  plugins: [preact()],
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
  },
});
