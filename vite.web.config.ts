import { defineConfig, loadEnv, mergeConfig } from 'vite';
import { nimiWebViteConfig } from '@nimiplatform/app-tools/web';
import shell from './vite.shell.config.ts';
export default defineConfig(({ command, mode }) => mergeConfig(mergeConfig(shell, {
  plugins: [{ name: 'paperless-web-entry', transformIndexHtml: { order: 'pre', handler: (html: string) => html.replace('/desktop.tsx','/web.tsx') } }],
  build: { outDir: '../../../dist-web' },
}), nimiWebViteConfig({ root: import.meta.dirname, env: { ...loadEnv(mode, import.meta.dirname, ''), ...process.env },
  credentialMode: 'same-origin-cookie', serve: command === 'serve', release: mode === 'web-release' })));
