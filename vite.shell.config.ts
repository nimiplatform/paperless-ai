import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { nimiAppVitePlugin } from '@nimiplatform/app-tools/vite';

const appRoot = import.meta.dirname;
const manifest = parse(readFileSync(new URL('./nimi.app.yaml', import.meta.url), 'utf8'));

const desktopBootstrap = {
  appId: manifest.app_id,
  slug: manifest.public_slug,
  displayName: manifest.locales?.en?.display_name ?? 'Paperless-AI',
  description: manifest.locales?.en?.summary ?? '',
  surfaceTone: manifest.surface_tone ?? 'auto',
  accessMode: manifest.access_mode === 'guest-preview' ? 'guest-preview' : 'auth-required',
  carrier: 'native',
  aiSlots: (manifest.ai_slots ?? []).map((slot: Record<string, unknown>) => ({
    slotId: slot.slot_id,
    capabilityContract: slot.capability_contract,
    ...(slot.label !== undefined ? { label: slot.label } : {}),
    ...(slot.description !== undefined ? { description: slot.description } : {}),
    ...(slot.required !== undefined ? { required: slot.required } : {}),
    ...(slot.local_only !== undefined ? { localOnly: slot.local_only } : {}),
  })),
};

const outDir = path.resolve(appRoot, 'dist/renderer');

export default defineConfig({
  root: path.resolve(appRoot, 'src/web/shell'),
  cacheDir: path.resolve(appRoot, 'node_modules/.vite/shell'),
  base: './',
  publicDir: false,
  define: {
    __PAPERLESS_DESKTOP_BOOTSTRAP__: JSON.stringify(desktopBootstrap),
  },
  plugins: [
    nimiAppVitePlugin({ root: appRoot }),
    react(),
    tailwindcss(),
  ],
  resolve: { dedupe: ['react', 'react-dom', 'react/jsx-runtime'] },
  build: { outDir, emptyOutDir: true },
});
