import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

/** Every webview MarkFlow runs in reads woff2, so the woff and ttf copies of the KaTeX fonts would only add weight. */
const katexWoff2Only = {
  name: 'katex-woff2-only',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!id.split('?')[0]!.endsWith('katex.min.css')) return null;
    return code.replace(/,url\([^)]*?\.woff\) format\("woff"\),url\([^)]*?\.ttf\) format\("truetype"\)/g, '');
  },
};

export default defineConfig({
  plugins: [katexWoff2Only, svelte()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**', '**/.tools/**'] } },
  build: { target: 'chrome105', sourcemap: false },
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
});
