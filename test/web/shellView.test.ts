import { describe, expect, it } from 'vitest';
import type { NimiAppScope, NimiAppSessionSnapshot } from '@nimiplatform/app-shell';
import {
  initialShellViewState,
  reduceRevoked,
  reduceScopeChange,
  reduceStateChange,
} from '../../src/web/shell/shell-view.js';

function makeScope(viewKey: string): NimiAppScope {
  return {
    client: {} as NimiAppScope['client'],
    features: {} as NimiAppScope['features'],
    signal: new AbortController().signal,
    viewKey,
  };
}

function signedInSnapshot(
  accountId: string,
  viewKey: string,
  scope: NimiAppScope | null,
  overrides: Partial<NimiAppSessionSnapshot> = {},
): NimiAppSessionSnapshot {
  return {
    identity: {
      status: 'signed-in',
      user: { displayName: accountId, accountId },
      viewKey: `identity-${accountId}`,
      signal: new AbortController().signal,
    },
    runtime: scope
      ? { status: 'connected', scope }
      : { status: 'recovering' },
    busy: 'none',
    issue: null,
    pendingRevocation: false,
    revoked: false,
    view: { viewKey, scope },
    webView: { viewKey, scope },
    ...overrides,
  };
}

function desktopSnapshot(
  accountId: string,
  scope: NimiAppScope | null,
  overrides: Partial<NimiAppSessionSnapshot> = {},
): NimiAppSessionSnapshot {
  return {
    identity: {
      status: 'signed-in',
      user: { displayName: accountId, accountId },
      viewKey: `identity-${accountId}`,
      signal: new AbortController().signal,
    },
    runtime: scope
      ? { status: 'connected', scope }
      : { status: 'recovering' },
    busy: 'none',
    issue: null,
    pendingRevocation: false,
    revoked: false,
    view: scope ? { viewKey: scope.viewKey, scope } : null,
    webView: null,
    ...overrides,
  };
}

describe('shell view lifecycle (revoked and view)', () => {
  it('retains the active web view on transient-disconnect and reconnects in place', () => {
    const scope1 = makeScope('conn-1');
    const connectedSnap = signedInSnapshot('acct-a', 'view-a', scope1);
    let state = initialShellViewState(connectedSnap, false);
    expect(state.view).toEqual({ scope: scope1, viewKey: 'view-a' });

    const offlineSnap = signedInSnapshot('acct-a', 'view-a', null);
    state = reduceScopeChange(
      state,
      { scope: null, viewKey: 'view-a', retained: true, reason: 'transient-disconnect' },
      offlineSnap,
      false,
    );
    state = reduceStateChange(state, offlineSnap, false);
    expect(state.view).toEqual({ scope: null, viewKey: 'view-a' });
    expect(state.retained).toBe(true);
    expect(state.reason).toBe('transient-disconnect');

    const scope2 = makeScope('conn-2');
    const reconnectedSnap = signedInSnapshot('acct-a', 'view-a', scope2);
    state = reduceScopeChange(
      state,
      { scope: scope2, viewKey: 'view-a', retained: true, reason: 'connected' },
      reconnectedSnap,
      false,
    );
    state = reduceStateChange(state, reconnectedSnap, false);
    expect(state.view).toEqual({ scope: scope2, viewKey: 'view-a' });
    expect(state.retained).toBe(true);
    expect(state.revoked).toBe(false);
  });

  it('clears the web view on manual-disconnect and keeps revocation cleared on explicit signed-out', () => {
    const scope1 = makeScope('conn-1');
    const connectedSnap = signedInSnapshot('acct-a', 'view-a', scope1);
    let state = initialShellViewState(connectedSnap, false);

    // Revocation locks and unmounts private archive state.
    const revokedSnap = signedInSnapshot('acct-a', 'view-a', null, {
      runtime: { status: 'unavailable' },
      revoked: true,
      view: null,
      webView: null,
      issue: { area: 'runtime', message: 'Paused', reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' },
    });
    state = reduceRevoked(state);
    state = reduceScopeChange(
      state,
      { scope: null, viewKey: null, retained: false, reason: 'revoked' },
      revokedSnap,
      false,
    );
    state = reduceStateChange(state, revokedSnap, false);
    expect(state.view).toBeNull();
    expect(state.revoked).toBe(true);

    // Explicit sign-out clears the revocation lock even when scope/viewKey were already null.
    const explicitSignedOutSnap: NimiAppSessionSnapshot = {
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected', reason: 'signed-out' },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      revoked: false,
      view: null,
      webView: null,
    };
    state = reduceStateChange(state, explicitSignedOutSnap, false);
    expect(state.view).toBeNull();
    expect(state.revoked).toBe(false);
    expect(state.reason).toBe('signed-out');
    expect(state.accountKey).toBeNull();

    // Manual disconnect clears view with retained: false.
    const scope2 = makeScope('conn-2');
    state = reduceScopeChange(
      state,
      { scope: scope2, viewKey: 'view-a2', retained: false, reason: 'connected' },
      signedInSnapshot('acct-a', 'view-a2', scope2),
      false,
    );
    const manualSnap = signedInSnapshot('acct-a', 'view-a2', null, {
      runtime: { status: 'disconnected', reason: 'manual-disconnect' },
      view: null,
      webView: null,
    });
    state = reduceScopeChange(
      state,
      { scope: null, viewKey: null, retained: false, reason: 'manual-disconnect' },
      manualSnap,
      false,
    );
    state = reduceStateChange(state, manualSnap, false);
    expect(state.view).toBeNull();
    expect(state.retained).toBe(false);
    expect(state.reason).toBe('manual-disconnect');
  });

  it('cleans up previous account viewKey on cross-account transient-disconnect without same-tick state-change resurrection', () => {
    const scopeA = makeScope('conn-a');
    let state = initialShellViewState(signedInSnapshot('acct-a', 'view-a', scopeA), false);
    expect(state.view?.viewKey).toBe('view-a');

    // A transient disconnect for a different account or viewKey must never retain account A's view,
    // and the immediately following same-tick nimi:state-change must not resurrect a scope: null view.
    const crossAccountOffline = signedInSnapshot('acct-b', 'view-b', null);
    state = reduceScopeChange(
      state,
      { scope: null, viewKey: 'view-b', retained: true, reason: 'transient-disconnect' },
      crossAccountOffline,
      false,
    );
    expect(state.view).toBeNull();
    expect(state.retained).toBe(false);

    state = reduceStateChange(state, crossAccountOffline, false);
    expect(state.view).toBeNull();
    expect(state.retained).toBe(false);
    expect(state.accountKey).toBe('acct-b');

    // Connecting as account B produces a brand new viewKey with retained: false.
    const scopeB = makeScope('conn-b');
    const snapB = signedInSnapshot('acct-b', 'view-b', scopeB);
    state = reduceScopeChange(
      state,
      { scope: scopeB, viewKey: 'view-b', retained: false, reason: 'connected' },
      snapB,
      false,
    );
    state = reduceStateChange(state, snapB, false);
    expect(state.view).toEqual({ scope: scopeB, viewKey: 'view-b' });
    expect(state.accountKey).toBe('acct-b');
    expect(state.retained).toBe(false);
  });

  it('does not resurrect a scope: null view on same-tick state-change after session-changed or non-retained transient-disconnect', () => {
    const scope1 = makeScope('conn-1');
    const connected = initialShellViewState(signedInSnapshot('acct-a', 'view-a', scope1), false);

    // session-changed with retained: false followed immediately by same-tick state-change
    const nextSessionOffline = signedInSnapshot('acct-a', 'view-a2', null);
    let state = reduceScopeChange(
      connected,
      { scope: null, viewKey: 'view-a2', retained: false, reason: 'session-changed' },
      nextSessionOffline,
      false,
    );
    expect(state.view).toBeNull();
    expect(state.retained).toBe(false);
    expect(state.reason).toBe('session-changed');

    state = reduceStateChange(state, nextSessionOffline, false);
    expect(state.view).toBeNull();
    expect(state.retained).toBe(false);
    expect(state.reason).toBe('session-changed');

    // Non-retained transient-disconnect followed immediately by same-tick state-change
    const sameViewOffline = signedInSnapshot('acct-a', 'view-a', null);
    let nonRetained = reduceScopeChange(
      connected,
      { scope: null, viewKey: 'view-a', retained: false, reason: 'transient-disconnect' },
      sameViewOffline,
      false,
    );
    expect(nonRetained.view).toBeNull();
    expect(nonRetained.retained).toBe(false);
    expect(nonRetained.reason).toBe('transient-disconnect');

    nonRetained = reduceStateChange(nonRetained, sameViewOffline, false);
    expect(nonRetained.view).toBeNull();
    expect(nonRetained.retained).toBe(false);
    expect(nonRetained.reason).toBe('transient-disconnect');
  });

  it('requires a live connection on first mount and uses the snapshot view key', () => {
    const offlineSnap = signedInSnapshot('acct-a', 'view-a', null);
    let state = initialShellViewState(null, false);
    state = reduceStateChange(state, offlineSnap, false);
    expect(state.view).toBeNull();
    expect(state.retained).toBe(false);
    expect(initialShellViewState(offlineSnap, false).view).toBeNull();

    // The live snapshot identifies the workspace even when the event omits its key.
    const scope2 = makeScope('conn-2');
    const reconnectedSnap = signedInSnapshot('acct-a', 'view-a', scope2);
    state = reduceScopeChange(
      state,
      { scope: scope2, viewKey: null, retained: true, reason: 'connected' },
      reconnectedSnap,
      false,
    );
    expect(state.view).toEqual({ scope: scope2, viewKey: 'view-a' });
    expect(state.retained).toBe(false);
    state = reduceStateChange(state, reconnectedSnap, false);
    expect(state.view).toEqual({ scope: scope2, viewKey: 'view-a' });
    expect(state.retained).toBe(false);

    // The same view can now retain the draft while offline.
    state = reduceScopeChange(
      state,
      { scope: null, viewKey: null, retained: true, reason: 'transient-disconnect' },
      offlineSnap,
      false,
    );
    expect(state.view).toEqual({ scope: null, viewKey: 'view-a' });
    expect(state.retained).toBe(true);
    state = reduceStateChange(state, offlineSnap, false);
    expect(state.view).toEqual({ scope: null, viewKey: 'view-a' });
    expect(state.retained).toBe(true);
  });

  it('transitions from manual-disconnect to explicit signed-out on state-change-only updates', () => {
    const scope1 = makeScope('conn-1');
    let state = initialShellViewState(signedInSnapshot('acct-a', 'view-a', scope1), false);

    const manualSnap = signedInSnapshot('acct-a', 'view-a', null, {
      runtime: { status: 'disconnected', reason: 'manual-disconnect' },
      view: null,
      webView: null,
    });
    state = reduceScopeChange(
      state,
      { scope: null, viewKey: null, retained: false, reason: 'manual-disconnect' },
      manualSnap,
      false,
    );
    state = reduceStateChange(state, manualSnap, false);
    expect(state.view).toBeNull();
    expect(state.retained).toBe(false);
    expect(state.reason).toBe('manual-disconnect');
    expect(state.accountKey).toBe('acct-a');

    // Because scope and viewKey are already null, signing out emits only nimi:state-change.
    const explicitSignedOutSnap: NimiAppSessionSnapshot = {
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected', reason: 'signed-out' },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      revoked: false,
      view: null,
      webView: null,
    };
    state = reduceStateChange(state, explicitSignedOutSnap, false);
    expect(state.view).toBeNull();
    expect(state.revoked).toBe(false);
    expect(state.retained).toBe(false);
    expect(state.reason).toBe('signed-out');
    expect(state.accountKey).toBeNull();
  });

  it('rejects a revoked or absent view on initial mount even with stale connection data', () => {
    const scope = makeScope('old');
    for (const desktop of [true, false]) {
      const revoked = signedInSnapshot('acct-a', 'view-a', scope, { revoked: true });
      const state = initialShellViewState(revoked, desktop);
      expect(state.revoked).toBe(true);
      expect(state.view).toBeNull();
      const absent = signedInSnapshot('acct-a', 'view-a', scope, { view: null });
      expect(initialShellViewState(absent, desktop).view).toBeNull();
    }
  });

  it('handles desktop lifecycle with realistic webView: null snapshots across scope-change and state-change', () => {
    const scope1 = makeScope('desk-1');
    const connectedSnap = desktopSnapshot('acct-a', scope1);
    let state = initialShellViewState(connectedSnap, true);
    expect(state.view).toEqual({ scope: scope1, viewKey: 'desk-1' });
    expect(state.retained).toBe(false);

    // Desktop never retains views without an active live scope across scope-change + state-change.
    const offlineSnap = desktopSnapshot('acct-a', null);
    state = reduceScopeChange(
      state,
      { scope: null, viewKey: 'desk-1', retained: true, reason: 'transient-disconnect' },
      offlineSnap,
      true,
    );
    expect(state.view).toBeNull();
    expect(state.retained).toBe(false);

    state = reduceStateChange(state, offlineSnap, true);
    expect(state.view).toBeNull();
    expect(state.retained).toBe(false);

    // Desktop gets a new view for the live connection.
    const scope2 = makeScope('desk-2');
    const reconnectedSnap = desktopSnapshot('acct-a', scope2);
    state = reduceScopeChange(
      state,
      { scope: scope2, viewKey: 'web-namespace-ignored', retained: true, reason: 'connected' },
      reconnectedSnap,
      true,
    );
    expect(state.view).toEqual({ scope: scope2, viewKey: 'desk-2' });
    expect(state.retained).toBe(false);
    expect(state.reason).toBe('connected');

    state = reduceStateChange(state, reconnectedSnap, true);
    expect(state.view).toEqual({ scope: scope2, viewKey: 'desk-2' });
    expect(state.retained).toBe(false);
    expect(state.reason).toBe('connected');
  });
});
