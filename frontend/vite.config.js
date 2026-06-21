import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': 'http://localhost:8787',
      '/sse': 'http://localhost:8787',
      '/ws': {
        target: 'ws://localhost:8787',
        ws: true
      }
    }
  },
  build: {
    target: 'es2022',
    outDir: 'dist'
  }
});
