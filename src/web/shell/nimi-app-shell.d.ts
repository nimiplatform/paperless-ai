import type { NimiShellBootstrap } from '@nimiplatform/app-shell';

declare global {
  const __PAPERLESS_DESKTOP_BOOTSTRAP__: NimiShellBootstrap;
}
