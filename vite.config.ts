import { execSync } from 'node:child_process';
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

/** The short commit hash for About; "dev" when git or a repository is not there. */
function buildHash(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev';
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  define: { __BUILD_HASH__: JSON.stringify(buildHash()) },
  plugins: [katexWoff2Only, svelte()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**', '**/.tools/**'] } },
  build: { target: 'chrome105', sourcemap: false },
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
});
