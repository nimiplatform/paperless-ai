import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { nimiAppVitePlugin } from '@nimiplatform/app-tools/vite';

const appRoot = import.meta.dirname;
const outDir = path.resolve(appRoot, 'dist-web');

export default defineConfig(({ mode }) => ({
  root: path.resolve(appRoot, 'src/web/shell'),
  cacheDir: path.resolve(appRoot, 'node_modules/.vite/web'),
  base: './',
  publicDir: false,
  plugins: [
    nimiAppVitePlugin({
      root: appRoot,
      credentialMode: 'same-origin-cookie',
      env: { ...loadEnv(mode, appRoot, ''), ...process.env },
      release: mode === 'web-release',
    }),
    {
      name: 'paperless-web-entry',
      transformIndexHtml: {
        order: 'pre',
        handler: (html: string) => html.replace('/desktop.tsx', '/web.tsx'),
      },
    },
    react(),
    tailwindcss(),
  ],
  resolve: { dedupe: ['react', 'react-dom', 'react/jsx-runtime'] },
  build: { outDir, emptyOutDir: true },
}));
