import { useEffect, useRef, useState } from 'react';
import {
  ensureNimiShellMounted,
  invokeShell,
  listenShell,
  type NimiAppScope,
  type NimiShellEvents,
} from '@nimiplatform/app-shell/runtime';
import { mountArchive } from './mount';

function DesktopArchive({ scope }: { scope: NimiAppScope }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [key, setKey] = useState('');
  const [active, setActive] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    invokeShell<{ url: string }>('archive.open', {}).then(
      (result) => {
        if (alive && !scope.signal.aborted) setUrl(result.url);
      },
      (cause) => {
        if (alive) setError(String(cause));
      },
    );
    return () => {
      alive = false;
    };
  }, [scope]);
  useEffect(() => {
    if (!url || !shell) return;
    const origin = new URL(url).origin;
    const syncAppearance = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== origin || scope.signal.aborted) return;
      const data = event.data;
      if (data?.type !== 'paperless.appearance' || (data.lang !== 'en' && data.lang !== 'de') ||
          (data.scheme !== 'light' && data.scheme !== 'dark')) return;
      document.documentElement.lang = data.lang;
      document.documentElement.dataset.nimiScheme = data.scheme;
    };
    const onSlotChange = ({ detail }: NimiShellEvents['nimi:slot-change']) => {
      if (!scope.signal.aborted && detail.slotId === 'main') {
        frame.current?.contentWindow?.postMessage({ type: 'paperless.text-model-changed' }, origin);
      }
    };
    window.addEventListener('message', syncAppearance);
    shell.addEventListener('nimi:slot-change', onSlotChange);
    return () => {
      window.removeEventListener('message', syncAppearance);
      shell.removeEventListener('nimi:slot-change', onSlotChange);
      delete document.documentElement.dataset.nimiScheme;
      document.documentElement.lang = 'en';
    };
  }, [scope, url]);
  if (error) return <p className="paperless-waiting" role="alert">{error}</p>;
  if (!url) return <p className="paperless-waiting" role="status">Opening your archive…</p>;
  return (
    <div className="flex h-full flex-col">
      <details className="border-b px-3 py-1">
        <summary>Web access</summary>
        <p>
          Choose a personal Paperless API key with the library and operation permissions you want to share. The key stays on this
          PC until the session ends.
        </p>
        <form
          className="my-2 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setShareError('');
            setSharing(true);
            try {
              await invokeShell(active ? 'archive.unshare' : 'archive.share', active ? {} : { key });
              setActive(!active);
              setKey('');
            } catch (err) {
              setShareError(String(err));
            } finally {
              setSharing(false);
            }
          }}
        >
          {!active && (
            <input
              aria-label="Personal Paperless API key"
              autoComplete="off"
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          )}
          <button disabled={sharing || (!active && !key.trim())}>
            {active ? 'Disconnect archive from Web' : 'Enable Web access'}
          </button>
        </form>
        {shareError && <p role="alert">{shareError}</p>}
      </details>
      <iframe
        ref={frame}
        title="Paperless-AI archive"
        src={url}
        className="min-h-0 w-full flex-1 border-0"
        sandbox="allow-forms allow-scripts allow-same-origin allow-downloads allow-modals allow-popups"
      />
    </div>
  );
}

if (typeof document !== 'undefined' && !document.getElementById('nimi-shell-bootstrap')) {
  const script = document.createElement('script');
  script.type = 'application/json';
  script.id = 'nimi-shell-bootstrap';
  script.textContent = JSON.stringify(__NIMI_APP_SHELL_BOOTSTRAP__);
  (document.head ?? document.documentElement).appendChild(script);
}

const shell = ensureNimiShellMounted(document);
const unlistenMenu = listenShell('nimi.chrome.command', (event) => {
  const commandId = (event.payload as { commandId?: unknown } | null)?.commandId;
  if (commandId === 'app.nimi-account') shell?.openCenter({ section: 'account' });
});
const dispose = mountArchive(true, (view) => view.scope && <DesktopArchive scope={view.scope} />);
import.meta.hot?.dispose(() => {
  void unlistenMenu.then((stop) => stop()).catch(() => undefined);
  dispose();
});
