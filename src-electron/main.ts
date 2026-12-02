import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, protocol, session, webContents } from 'electron';
import { configureNimiElectronAppHostProfile } from '@nimiplatform/kit/shell/electron/host-profile';

declare const __NIMI_ELECTRON_PRODUCTION__: boolean;

// Bind user data, session data and temp to the Host profile Nimi Desktop
// prepared under the selected data root, before any session or window and
// before the rest of Kit loads: a module that failed to load first would
// leave Electron on its default paths in the OS user's profile.
try {
  configureNimiElectronAppHostProfile(app);
} catch (error) {
  process.stderr.write(`[nimi-app-host-profile] ${error instanceof Error ? error.message : String(error)}\n`);
  app.exit(78);
  throw error;
}

const {
  createNimiElectronAppChromeHost,
  createNimiElectronAppChromeWindowOptions,
  isAllowedElectronRendererUrl,
  registerNimiElectronAppAssetProtocolScheme,
  registerNimiElectronAppBridge,
} = await import('@nimiplatform/kit/shell/electron/main');

const APP_ID = 'io.github.nimiplatform.paperless-ai';
const NATIVE_BUNDLE_IDENTIFIER = 'ai.nimi.apps.io.github.nimiplatform.paperless-ai';
const IS_PRODUCTION_BUNDLE = typeof __NIMI_ELECTRON_PRODUCTION__ !== 'undefined' && __NIMI_ELECTRON_PRODUCTION__;
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, '..');
const appIconPath = path.join(
  currentDir,
  process.platform === 'win32' ? 'app-icon.ico' : process.platform === 'darwin' ? 'app-icon-macos.png' : 'app-icon.png',
);
if (IS_PRODUCTION_BUNDLE && !existsSync(appIconPath)) throw new Error('Packaged App icon is missing.');
const windowIcon = existsSync(appIconPath) ? appIconPath : undefined;
const preloadPath = path.join(currentDir, 'preload.cjs');

const developmentRendererUrl = readDevelopmentRendererUrl();
let rendererUrl = developmentRendererUrl;
const allowedRendererUrls: string[] = rendererUrl ? [rendererUrl] : [];
const archiveRoot = app.isPackaged ? path.join(process.resourcesPath, 'archive') : appRoot;
type Archive = { url: string; close(): Promise<void> };
type BusinessServices = import('@nimiplatform/kit/shell/electron/main').NimiElectronAppBusinessServices;
type ArchiveModule = {
  startArchive(options: {
    dataDir: string;
    staticDir: string;
    frameOrigin: string;
    nimi: { services: BusinessServices; signal: AbortSignal };
  }): Promise<Archive>;
};
let sharing: Promise<Awaited<ReturnType<typeof import('./archive-provider.js').offerArchive>>> | undefined;
let shareController: AbortController | undefined;
function stopSharing() {
  shareController?.abort();
  shareController = undefined;
  sharing = undefined;
}
let scope: AbortController | undefined;
let archive: Promise<Archive> | undefined;
let closing = Promise.resolve();
let shellServer: Archive | undefined;
function closeArchive() {
  stopSharing();
  scope?.abort();
  scope = undefined;
  if (archive)
    closing = archive.then(
      (a) => a.close(),
      () => undefined,
    );
  archive = undefined;
}

let resettingRenderer = false;
let quitting = false;

app.setName('Paperless-AI');
if (process.platform === 'win32') {
  app.setAppUserModelId(IS_PRODUCTION_BUNDLE ? NATIVE_BUNDLE_IDENTIFIER : `ai.nimi.dev.apps.${APP_ID}`);
}
let chromeHost: ReturnType<typeof createNimiElectronAppChromeHost>;
registerNimiElectronAppAssetProtocolScheme(protocol);

void app.whenReady().then(async () => {
  if (process.platform === 'darwin' && !IS_PRODUCTION_BUNDLE && windowIcon) app.dock?.setIcon(windowIcon);
  if (!rendererUrl) {
    const shellModule = await import(pathToFileURL(path.join(archiveRoot, 'dist/server/shell.js')).href);
    shellServer = (await shellModule.serveDesktopShell(path.join(appRoot, 'dist/renderer'))) as Archive;
    rendererUrl = shellServer.url;
    allowedRendererUrls.push(rendererUrl);
  }
  chromeHost = createNimiElectronAppChromeHost({
    metadata: { name: 'Paperless-AI', version: app.getVersion() },
    allowedRendererUrls,
    app,
    appCommands: [{ id: 'app.nimi-account', menu: 'file', labels: { en: 'Nimi account', zh: 'Nimi 账号' } }],
    menu: {
      buildFromTemplate: (template) => Menu.buildFromTemplate(template as Electron.MenuItemConstructorOptions[]),
      setApplicationMenu: (menu) => Menu.setApplicationMenu(menu as Electron.Menu | null),
    },
  });
  const bridge = registerNimiElectronAppBridge({
    chromeHost,
    appId: APP_ID,
    allowedRendererUrls,
    assetMediaPlatform: { protocol, webRequest: session.defaultSession.webRequest, webContents },
    ipcMain,
    onSessionReady: () => {
      scope ??= new AbortController();
    },
    appCommandHandlers: {
      'archive.share': async ({ payload }) => {
        if (Object.keys(payload).length !== 1 || typeof payload.key !== 'string' || !payload.key.trim() || !scope || !archive)
          throw new Error('A personal Paperless archive key is required');
        if (sharing) throw new Error('Web access is already active');
        const controller = new AbortController();
        shareController = controller;
        const signal = AbortSignal.any([controller.signal, scope.signal]);
        const { url } = await archive;
        const { offerArchive } = await import('./archive-provider.js');
        signal.throwIfAborted();
        const started = offerArchive(bridge.services.integration, url, payload.key, signal);
        sharing = started;
        try {
          const provider = await started;
          void provider.ended
            .catch(() => undefined)
            .finally(() => {
              if (sharing === started) stopSharing();
            });
          signal.throwIfAborted();
          return { active: true };
        } catch (error) {
          if (sharing === started) stopSharing();
          throw error;
        }
      },
      'archive.unshare': async () => {
        stopSharing();
        return { active: false };
      },
      'archive.open': async ({ payload }) => {
        if (Object.keys(payload).length || !scope) throw new Error('Archive session unavailable');
        const signal = scope.signal;
        if (!archive) {
          const opening = closing.then(async () => {
            signal.throwIfAborted();
            const backend: ArchiveModule = await import(pathToFileURL(path.join(archiveRoot, 'dist/server/index.js')).href);
            signal.throwIfAborted();
            return backend.startArchive({
              dataDir: path.join(app.getPath('userData'), 'archive'),
              staticDir: path.join(archiveRoot, 'dist/public'),
              frameOrigin: new URL(rendererUrl).origin,
              nimi: { services: bridge.services, signal },
            });
          });
          archive = opening;
          void opening.catch(() => {
            if (archive === opening) archive = undefined;
          });
        }
        const result = await archive;
        signal.throwIfAborted();
        return { url: result.url };
      },
    },
    onSessionInvalidated: () => {
      closeArchive();
      resetAccountScopedRenderer();
    },
  });
  await createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !resettingRenderer && BrowserWindow.getAllWindows().length === 0) app.quit();
});
app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault();
  quitting = true;
  closeArchive();
  void Promise.allSettled([closing, shellServer?.close()]).then(() => app.quit());
});

// A revoked/account-changed scope must not leave renderer timers or queued
// promises alive to use the rebound Host. This does not run on normal renewal.
function resetAccountScopedRenderer(): void {
  const windows = BrowserWindow.getAllWindows();
  if (quitting || windows.length === 0) return;
  resettingRenderer = true;
  try {
    for (const window of windows) window.destroy();
    void createMainWindow().catch((error: unknown) => {
      process.stderr.write(`[nimi-app-session-reset] ${error instanceof Error ? error.message : String(error)}\n`);
    });
  } finally {
    resettingRenderer = false;
  }
}

async function createMainWindow(): Promise<void> {
  const window = new BrowserWindow({
    ...createNimiElectronAppChromeWindowOptions(),
    width: 1180,
    height: 780,
    minWidth: 360,
    minHeight: 560,
    title: 'Paperless-AI',
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  chromeHost.bindWindow(window);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedElectronRendererUrl(url, allowedRendererUrls)) event.preventDefault();
  });
  try {
    await window.loadURL(rendererUrl);
  } catch (error) {
    if (!window.isDestroyed()) throw error;
  }
}

function readDevelopmentRendererUrl(): string {
  const flag = '--nimi-dev-renderer-url';
  const prefix = '--nimi-dev-renderer-url=';
  const hasDevelopmentRendererArgument = process.argv.some((value) => value === flag || value.startsWith(prefix));
  if (IS_PRODUCTION_BUNDLE && hasDevelopmentRendererArgument) {
    throw new Error('The production Electron bundle rejects --nimi-dev-renderer-url.');
  }
  if (process.argv.includes(flag)) throw new Error('Nimi development renderer URL is missing.');
  const values = process.argv.filter((value) => value.startsWith(prefix));
  if (values.length === 0) return '';
  if (values.length !== 1) throw new Error('Nimi development renderer URL must be singular.');
  const selected = values[0];
  if (!selected) throw new Error('Nimi development renderer URL is missing.');
  const raw = selected.slice(prefix.length);
  const parsed = new URL(raw);
  if (
    parsed.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname.toLowerCase()) ||
    !parsed.port ||
    parsed.username ||
    parsed.password ||
    (parsed.pathname !== '/' && parsed.pathname !== '') ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error('Nimi development renderer URL must be exact loopback.');
  }
  return parsed.origin;
}
