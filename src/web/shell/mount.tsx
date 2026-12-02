import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { NimiAppAccessGate, NimiAppSessionProvider, NimiAccountControl } from '@nimiplatform/kit/auth/app';
import type { NimiAppSession, NimiAppWebView } from '@nimiplatform/kit/core/app-session';
import { NimiAppChrome } from '@nimiplatform/kit/ui/app-chrome';
import { NimiThemeProvider, TooltipProvider } from '@nimiplatform/kit/ui';
import { AppModelConfigSurface } from '@nimiplatform/kit/features/model-config/ui';
import pkg from '../../../package.json';
import './styles.css';

const language = navigator.language.startsWith('zh') ? 'zh' : 'en';
function Frame({ desktop, render }: { desktop: boolean; render: (view: NimiAppWebView) => ReactNode }) {
  const [settings, setSettings] = useState(false);
  const contents = (view: NimiAppWebView) => (
    <>
      <header className="flex items-center justify-end gap-3 border-b p-2">
        <button
          type="button"
          className="rounded border px-3 py-1"
          aria-expanded={settings}
          onClick={() => setSettings(!settings)}
        >
          {language === 'zh' ? '模型设置' : 'Model settings'}
        </button>
        {desktop && <NimiAccountControl language={language} />}
      </header>
      {settings && view.scope && (
        <section className="max-h-[60vh] overflow-auto p-4" aria-label="Model settings">
          <AppModelConfigSurface
            scope={view.scope}
            appId="io.github.nimiplatform.paperless-ai"
            capabilityContracts={['text.generate', 'text.embed', 'document.ocr']}
            language={language}
          />
        </section>
      )}
      <main className="min-h-0 flex-1 overflow-auto">{render(view)}</main>
    </>
  );
  return (
    <div className="flex h-dvh min-h-0 flex-col">
      {desktop && (
        <NimiAppChrome metadata={{ name: 'Paperless-AI', version: pkg.version, license: pkg.license }} locale={language} />
      )}
      {desktop ? (
        <NimiAppAccessGate language={language} title="Paperless-AI">
          {(scope) => contents({ scope, viewKey: scope.viewKey })}
        </NimiAppAccessGate>
      ) : (
        <NimiAppAccessGate language={language} title="Paperless-AI" retainWebView>
          {contents}
        </NimiAppAccessGate>
      )}
    </div>
  );
}
export function mountArchive(session: NimiAppSession, desktop: boolean, render: (view: NimiAppWebView) => ReactNode) {
  const root = createRoot(document.getElementById('root')!);
  root.render(
    <NimiThemeProvider accentPack="nimi-accent">
      <TooltipProvider>
        <NimiAppSessionProvider session={session}>
          <Frame desktop={desktop} render={render} />
        </NimiAppSessionProvider>
      </TooltipProvider>
    </NimiThemeProvider>,
  );
  void session.start();
  if (import.meta.hot)
    import.meta.hot.dispose(() => {
      root.unmount();
      session.dispose();
    });
}
