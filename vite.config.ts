import { defineConfig } from 'vite';

// Relative base so the same build works inside the native apps and on GitHub Pages.
export default defineConfig({
  base: './',
  build: { target: 'es2020' },
});
