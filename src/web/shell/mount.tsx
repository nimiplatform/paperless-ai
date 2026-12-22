import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppWebView,
  type NimiShellElement,
  type NimiShellEvents,
} from '@nimiplatform/app-shell';
import {
  initialShellViewState,
  reduceRevoked,
  reduceScopeChange,
  reduceStateChange,
  type ShellViewState,
} from './shell-view';
import './styles.css';

export const language = navigator.language.startsWith('zh') ? 'zh' : 'en';
type ArchiveRender = (view: NimiAppWebView) => ReactNode;

function useNimiShellView(desktop: boolean) {
  const [state, setState] = useState<ShellViewState>(() => {
    const shell = getNimiShell();
    return initialShellViewState(shell?.snapshot ?? null, shell?.scope ?? null, desktop);
  });

  useEffect(() => {
    const controller = new AbortController();
    let attached: NimiShellElement | null = null;
    const onScopeChange = (event: NimiShellEvents['nimi:scope-change']) => {
      if (!attached) return;
      const snapshot = attached.snapshot;
      setState((prev) => reduceScopeChange(prev, event.detail, snapshot, desktop));
    };
    const onRevoked = () => {
      setState((prev) => reduceRevoked(prev));
    };
    const onStateChange = (event: NimiShellEvents['nimi:state-change']) => {
      if (!attached) return;
      const scope = attached.scope;
      setState((prev) => reduceStateChange(prev, event.detail.snapshot, scope, desktop));
    };

    void waitForNimiShell({ signal: controller.signal, timeoutMs: 0 })
      .then((shell) => {
        if (controller.signal.aborted) return;
        attached = shell;
        setState((prev) => reduceStateChange(prev, shell.snapshot, shell.scope, desktop));
        shell.addEventListener('nimi:scope-change', onScopeChange);
        shell.addEventListener('nimi:revoked', onRevoked);
        shell.addEventListener('nimi:state-change', onStateChange);
      })
      .catch(() => undefined);

    return () => {
      controller.abort();
      if (attached) {
        attached.removeEventListener('nimi:scope-change', onScopeChange);
        attached.removeEventListener('nimi:revoked', onRevoked);
        attached.removeEventListener('nimi:state-change', onStateChange);
      }
    };
  }, [desktop]);

  return state;
}

function Frame({ desktop, render }: { desktop: boolean; render: ArchiveRender }) {
  const { view } = useNimiShellView(desktop);

  return (
    <main className="paperless-main" key={view?.viewKey ?? 'empty'}>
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
