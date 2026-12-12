import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppSessionSnapshot,
  type NimiAppWebView,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import './styles.css';

export const language = navigator.language.startsWith('zh') ? 'zh' : 'en';
type ArchiveRender = (view: NimiAppWebView) => ReactNode;

function useNimiShellState() {
  const [state, setState] = useState<{
    snapshot: NimiAppSessionSnapshot | null;
    scope: NimiShellElement['scope'];
  }>(() => {
    const shell = getNimiShell();
    return {
      snapshot: shell?.snapshot ?? null,
      scope: shell?.scope ?? null,
    };
  });

  useEffect(() => {
    const controller = new AbortController();
    let attached: NimiShellElement | null = null;
    const sync = (shell: NimiShellElement) => {
      setState({ snapshot: shell.snapshot, scope: shell.scope });
    };
    const onUpdate = () => {
      if (attached) sync(attached);
    };

    void waitForNimiShell({ signal: controller.signal, timeoutMs: 0 })
      .then((shell) => {
        if (controller.signal.aborted) return;
        attached = shell;
        sync(shell);
        shell.addEventListener('nimi:state-change', onUpdate);
        shell.addEventListener('nimi:scope-change', onUpdate);
      })
      .catch(() => undefined);

    return () => {
      controller.abort();
      if (attached) {
        attached.removeEventListener('nimi:state-change', onUpdate);
        attached.removeEventListener('nimi:scope-change', onUpdate);
      }
    };
  }, []);

  return state;
}

function Frame({ desktop, render }: { desktop: boolean; render: ArchiveRender }) {
  const { snapshot, scope } = useNimiShellState();
  let view: NimiAppWebView | null = null;
  if (snapshot?.pendingRevocation) return null;
  if (desktop) {
    if (scope) {
      view = { scope, viewKey: scope.viewKey };
    }
  } else if (snapshot?.identity.status === 'signed-in') {
    const viewKey =
      snapshot.webView?.viewKey ??
      (snapshot.runtime.status === 'connected' ? snapshot.runtime.scope.viewKey : null);
    if (viewKey) {
      view = { scope: snapshot.webView?.scope ?? scope, viewKey };
    }
  }

  return (
    <main className="paperless-main" key={view?.viewKey}>
      {view ? render(view) : desktop && (
        <p className="paperless-waiting" role="status">
          {language === 'zh' ? '正在连接档案库…' : 'Connecting to your archive…'}
        </p>
      )}
    </main>
  );
}

export function mountArchive(desktop: boolean, render: ArchiveRender) {
  const root = createRoot(document.getElementById('root')!);
  root.render(<Frame desktop={desktop} render={render} />);
  return () => {
    root.unmount();
  };
}
