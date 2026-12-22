import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiAppWebView,
  NimiScopeChangeReason,
  NimiShellEvents,
} from '@nimiplatform/app-shell';

export interface ShellViewState {
  readonly view: NimiAppWebView | null;
  readonly revoked: boolean;
  readonly retained: boolean;
  readonly reason: NimiScopeChangeReason | null;
  readonly accountKey: string | null;
}

function identityAccountKey(snapshot: NimiAppSessionSnapshot | null): string | null {
  if (snapshot?.identity.status !== 'signed-in') return null;
  return snapshot.identity.user?.accountId ?? snapshot.identity.viewKey;
}

function isExplicitSignOut(snapshot: NimiAppSessionSnapshot | null): boolean {
  return snapshot?.runtime.status === 'disconnected' && snapshot.runtime.reason === 'signed-out';
}

function resolveSnapshotView(
  snapshot: NimiAppSessionSnapshot | null,
  scope: NimiAppScope | null,
  desktop: boolean,
): NimiAppWebView | null {
  if (!snapshot || snapshot.pendingRevocation) return null;
  if (desktop) {
    if (snapshot.runtime.status !== 'connected') return null;
    const activeScope = scope ?? snapshot.runtime.scope;
    return activeScope && !activeScope.signal.aborted
      ? { scope: activeScope, viewKey: activeScope.viewKey }
      : null;
  }
  if (snapshot.identity.status !== 'signed-in') return null;
  if (snapshot.runtime.status === 'connected') {
    const connectedScope = snapshot.webView?.scope ?? snapshot.runtime.scope;
    const viewKey = snapshot.webView?.viewKey ?? snapshot.runtime.scope.viewKey;
    return connectedScope.signal.aborted ? null : { scope: connectedScope, viewKey };
  }
  if (snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason) {
    return null;
  }
  if (snapshot.webView) {
    return { scope: snapshot.webView.scope, viewKey: snapshot.webView.viewKey };
  }
  return null;
}

export function initialShellViewState(
  snapshot: NimiAppSessionSnapshot | null,
  scope: NimiAppScope | null,
  desktop: boolean,
): ShellViewState {
  const view = resolveSnapshotView(snapshot, scope, desktop);
  return {
    view,
    revoked: Boolean(snapshot?.pendingRevocation),
    retained: Boolean(!desktop && view && !view.scope),
    reason: view?.scope ? 'connected' : null,
    accountKey: identityAccountKey(snapshot),
  };
}

export function reduceRevoked(prev: ShellViewState): ShellViewState {
  return {
    view: null,
    revoked: true,
    retained: false,
    reason: 'revoked',
    accountKey: prev.accountKey,
  };
}

export function reduceScopeChange(
  prev: ShellViewState,
  detail: NimiShellEvents['nimi:scope-change']['detail'],
  snapshot: NimiAppSessionSnapshot | null,
  desktop: boolean,
): ShellViewState {
  const nextAccountKey = identityAccountKey(snapshot);
  const accountChanged =
    prev.accountKey !== null &&
    nextAccountKey !== null &&
    prev.accountKey !== nextAccountKey;

  if (detail.reason === 'revoked') {
    return {
      view: null,
      revoked: true,
      retained: false,
      reason: 'revoked',
      accountKey: nextAccountKey ?? prev.accountKey,
    };
  }

  if (detail.reason === 'signed-out') {
    // Explicit sign-out clears revocation lock and discards all account-scoped view state.
    return {
      view: null,
      revoked: Boolean(snapshot?.pendingRevocation),
      retained: false,
      reason: 'signed-out',
      accountKey: null,
    };
  }

  if (detail.reason === 'manual-disconnect' || detail.reason === 'session-changed') {
    return {
      view: null,
      revoked: prev.revoked,
      retained: false,
      reason: detail.reason,
      accountKey: detail.reason === 'session-changed' ? nextAccountKey : (nextAccountKey ?? prev.accountKey),
    };
  }

  if (detail.reason === 'transient-disconnect') {
    const viewKey = detail.viewKey ?? snapshot?.webView?.viewKey ?? null;
    const sameView =
      prev.view !== null ? prev.view.viewKey === viewKey : prev.reason === null;
    const canRetain =
      !desktop &&
      detail.retained &&
      !prev.revoked &&
      !snapshot?.pendingRevocation &&
      !accountChanged &&
      Boolean(viewKey) &&
      sameView;
    return {
      view: canRetain && viewKey ? { scope: null, viewKey } : null,
      revoked: prev.revoked,
      retained: canRetain,
      reason: 'transient-disconnect',
      accountKey: nextAccountKey ?? prev.accountKey,
    };
  }

  if (snapshot?.pendingRevocation || !detail.scope || detail.scope.signal.aborted) {
    return {
      view: null,
      revoked: Boolean(snapshot?.pendingRevocation) || prev.revoked,
      retained: false,
      reason: 'connected',
      accountKey: nextAccountKey,
    };
  }

  const viewKey = desktop
    ? detail.scope.viewKey
    : (detail.viewKey ?? snapshot?.webView?.viewKey ?? detail.scope.viewKey);
  const retained = Boolean(!desktop && detail.retained && !accountChanged && prev.view?.viewKey === viewKey);
  return {
    view: { scope: detail.scope, viewKey },
    revoked: false,
    retained,
    reason: 'connected',
    accountKey: nextAccountKey,
  };
}

export function reduceStateChange(
  prev: ShellViewState,
  snapshot: NimiAppSessionSnapshot | null,
  scope: NimiAppScope | null,
  desktop: boolean,
): ShellViewState {
  if (!snapshot) {
    return { view: null, revoked: false, retained: false, reason: null, accountKey: null };
  }

  if (snapshot.pendingRevocation) {
    return {
      view: null,
      revoked: true,
      retained: false,
      reason: 'revoked',
      accountKey: prev.accountKey,
    };
  }

  // Explicit sign-out clears prior revocation state even if scope/viewKey were already null.
  if (isExplicitSignOut(snapshot)) {
    return {
      view: null,
      revoked: false,
      retained: false,
      reason: 'signed-out',
      accountKey: null,
    };
  }

  const nextAccountKey = identityAccountKey(snapshot);
  const accountChanged =
    prev.accountKey !== null &&
    nextAccountKey !== null &&
    prev.accountKey !== nextAccountKey;

  if (snapshot.identity.status === 'signed-out') {
    return {
      view: null,
      revoked: prev.revoked,
      retained: false,
      reason: prev.reason === 'revoked' ? 'revoked' : 'signed-out',
      accountKey: null,
    };
  }

  if (snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason === 'manual-disconnect') {
    return {
      view: null,
      revoked: prev.revoked,
      retained: false,
      reason: 'manual-disconnect',
      accountKey: nextAccountKey,
    };
  }

  if (prev.revoked && snapshot.runtime.status !== 'connected') {
    return {
      view: null,
      revoked: true,
      retained: false,
      reason: 'revoked',
      accountKey: nextAccountKey,
    };
  }

  const resolved = resolveSnapshotView(snapshot, scope, desktop);
  if (!resolved) {
    return {
      view: null,
      revoked: prev.revoked,
      retained: false,
      reason: prev.reason,
      accountKey: nextAccountKey,
    };
  }

  if (accountChanged && !resolved.scope) {
    return {
      view: null,
      revoked: false,
      retained: false,
      reason: 'session-changed',
      accountKey: nextAccountKey,
    };
  }

  if (resolved.scope) {
    const retained = Boolean(!desktop && !accountChanged && prev.view?.viewKey === resolved.viewKey && prev.retained);
    return {
      view: resolved,
      revoked: false,
      retained,
      reason: 'connected',
      accountKey: nextAccountKey,
    };
  }

  const canHydrateInitial = prev.view === null && prev.reason === null;
  const sameRetainedView =
    !desktop &&
    !accountChanged &&
    (canHydrateInitial || (prev.view !== null && prev.view.viewKey === resolved.viewKey));
  return {
    view: sameRetainedView ? resolved : null,
    revoked: false,
    retained: sameRetainedView,
    reason: sameRetainedView
      ? 'transient-disconnect'
      : prev.view === null && prev.reason !== null && prev.reason !== 'connected'
        ? prev.reason
        : 'session-changed',
    accountKey: nextAccountKey,
  };
}
