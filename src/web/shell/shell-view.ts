import type {
  NimiAppSessionSnapshot,
  NimiAppView,
  NimiScopeChangeReason,
  NimiShellEvents,
} from '@nimiplatform/app-shell';

export interface ShellViewState {
  readonly view: NimiAppView | null;
  readonly revoked: boolean;
  readonly retained: boolean;
  readonly reason: NimiScopeChangeReason | null;
  readonly accountKey: string | null;
}

function identityAccountKey(snapshot: NimiAppSessionSnapshot | null): string | null {
  if (snapshot?.identity.status !== 'signed-in') return null;
  return snapshot.identity.user?.accountId ?? snapshot.identity.viewKey;
}

export function initialShellViewState(
  snapshot: NimiAppSessionSnapshot | null,
  desktop: boolean,
): ShellViewState {
  return reduceStateChange(
    { view: null, revoked: false, retained: false, reason: null, accountKey: null },
    snapshot,
    desktop,
  );
}

export function reduceRevoked(prev: ShellViewState): ShellViewState {
  return { ...prev, view: null, revoked: true, retained: false, reason: 'revoked' };
}

export function reduceScopeChange(
  prev: ShellViewState,
  detail: NimiShellEvents['nimi:scope-change']['detail'],
  snapshot: NimiAppSessionSnapshot,
  desktop: boolean,
): ShellViewState {
  if (detail.reason === 'revoked' || snapshot.revoked) return reduceRevoked(prev);
  const next = reduceStateChange(prev, snapshot, desktop);
  if (detail.reason !== 'connected' && !detail.retained) {
    return { ...next, view: null, retained: false, reason: detail.reason };
  }
  return { ...next, retained: next.retained && detail.retained };
}

export function reduceStateChange(
  prev: ShellViewState,
  snapshot: NimiAppSessionSnapshot | null,
  desktop: boolean,
): ShellViewState {
  if (snapshot?.revoked) return reduceRevoked(prev);
  const accountKey = identityAccountKey(snapshot);
  const closed = { view: null, revoked: false, retained: false, accountKey };
  if (!snapshot) return { ...closed, reason: null };
  if (snapshot.identity.status !== 'signed-in') return { ...closed, reason: 'signed-out' };
  if (snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason) {
    return { ...closed, reason: snapshot.runtime.reason };
  }

  const { view } = snapshot;
  if (!view || view.scope?.signal.aborted) return { ...closed, reason: 'session-changed' };
  const sameView = !desktop && prev.accountKey === accountKey && prev.view?.viewKey === view.viewKey;
  // Offline drafts belong only to an archive that has already opened with a live scope.
  if (!view.scope && !sameView) {
    return { ...closed, reason: prev.view ? 'session-changed' : prev.reason };
  }
  return {
    view,
    revoked: false,
    retained: sameView && (!view.scope || prev.retained),
    reason: view.scope ? 'connected' : 'transient-disconnect',
    accountKey,
  };
}
