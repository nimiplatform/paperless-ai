import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { nimiAppVitePlugin } from '@nimiplatform/app-tools/vite';

const appRoot = import.meta.dirname;
const outDir = path.resolve(appRoot, 'dist/renderer');

export default defineConfig({
  root: path.resolve(appRoot, 'src/web/shell'),
  cacheDir: path.resolve(appRoot, 'node_modules/.vite/shell'),
  base: './',
  publicDir: false,
  plugins: [
    nimiAppVitePlugin({ root: appRoot }),
    react(),
    tailwindcss(),
  ],
  resolve: { dedupe: ['react', 'react-dom', 'react/jsx-runtime'] },
  build: { outDir, emptyOutDir: true },
});
