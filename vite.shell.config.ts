import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({
  root: 'src/web/shell',
  base: './',
  publicDir: false,
  plugins: [react(), tailwindcss()],
  resolve: { dedupe: ['react','react-dom','react/jsx-runtime'] },
  build: { outDir: '../../../dist/renderer', emptyOutDir: true },
});
