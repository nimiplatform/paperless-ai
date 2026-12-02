import { useEffect, useState } from 'react';
import { createDesktopNimiAppSession } from '@nimiplatform/kit/auth/app/desktop';
import { installNimiShellRuntimeBridge, invokeShell } from '@nimiplatform/kit/shell/renderer/bridge';
import { mountArchive } from './mount';
import type { NimiAppScope } from '@nimiplatform/kit/core/app-session';

function DesktopArchive({ scope }: { scope: NimiAppScope }) {
  const [key, setKey] = useState('');
  const [active, setActive] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    invokeShell<{ url: string }>('archive.open', {}).then(
      (result) => {
        if (active && !scope.signal.aborted) setUrl(result.url);
      },
      (cause) => {
        if (active) setError(String(cause));
      },
    );
    return () => {
      active = false;
    };
  }, [scope]);
  if (error) return <p role="alert">{error}</p>;
  if (!url) return <p role="status">Opening your archive…</p>;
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
        title="Paperless-AI archive"
        src={url}
        className="min-h-0 w-full flex-1 border-0"
        sandbox="allow-forms allow-scripts allow-same-origin allow-downloads allow-modals allow-popups"
      />
    </div>
  );
}

installNimiShellRuntimeBridge();
mountArchive(createDesktopNimiAppSession(), true, (view) => view.scope && <DesktopArchive scope={view.scope} />);
