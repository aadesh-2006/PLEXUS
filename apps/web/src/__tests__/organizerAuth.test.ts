import { describe, expect, it } from 'vitest';
import {
  OrganizerAuthController,
  type TokenStorage,
} from '../hooks/organizerAuthController';

function createMemoryStorage(initial: Record<string, string> = {}): TokenStorage {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('OrganizerAuthController', () => {
  it('restores a stored session on initial load and clears invalid stored tokens', async () => {
    const validStorage = createMemoryStorage({ plexus_organizer_token: 'stored_tok_1' });
    const calls: string[] = [];

    const validCtrl = new OrganizerAuthController({
      apiBase: 'http://127.0.0.1:3001',
      storage: validStorage,
      fetchFn: async (input) => {
        calls.push(String(input));
        return jsonResponse({ authenticated: true, role: 'organizer' });
      },
      onChange: () => {},
    });

    await validCtrl.restoreSession();
    expect(calls).toEqual(['http://127.0.0.1:3001/api/organizer/session']);
    expect(validCtrl.getState().authenticated).toBe(true);
    expect(validCtrl.getState().checking).toBe(false);

    const badStorage = createMemoryStorage({ plexus_organizer_token: 'expired_tok' });
    const badCtrl = new OrganizerAuthController({
      apiBase: 'http://127.0.0.1:3001',
      storage: badStorage,
      fetchFn: async () => jsonResponse({ error: 'Unauthorized' }, 401),
      onChange: () => {},
    });

    await badCtrl.restoreSession();
    expect(badCtrl.getState().authenticated).toBe(false);
    expect(badCtrl.getState().token).toBeNull();
    expect(badStorage.getItem('plexus_organizer_token')).toBeNull();
  });

  it('does not call GET /api/organizer/session after successful login', async () => {
    const storage = createMemoryStorage();
    const calls: string[] = [];

    const ctrl = new OrganizerAuthController({
      apiBase: 'http://127.0.0.1:3001',
      storage,
      fetchFn: async (input) => {
        calls.push(String(input));
        return jsonResponse({ token: 'fresh_org_tok', role: 'organizer' });
      },
      onChange: () => {},
    });

    await ctrl.restoreSession();
    const ok = await ctrl.login('valid-key');

    expect(ok).toBe(true);
    expect(ctrl.getState().authenticated).toBe(true);
    expect(ctrl.getState().token).toBe('fresh_org_tok');
    expect(calls).toEqual(['http://127.0.0.1:3001/api/organizer/login']);
  });

  it('prevents stale restoreSession from overwriting a newer login and handles logout/401', async () => {
    const storage = createMemoryStorage({ plexus_organizer_token: 'old_tok' });
    const restoreDeferred = createDeferred<Response>();
    const logoutCalls: string[] = [];

    const ctrl = new OrganizerAuthController({
      apiBase: 'http://127.0.0.1:3001',
      storage,
      fetchFn: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/session')) return restoreDeferred.promise;
        if (url.endsWith('/login')) {
          return jsonResponse({ token: 'new_tok', role: 'organizer' });
        }
        if (url.endsWith('/logout')) {
          logoutCalls.push(
            (init?.headers as Record<string, string> | undefined)?.Authorization ?? '',
          );
          return jsonResponse({ loggedOut: true, revoked: true });
        }
        return jsonResponse({}, 404);
      },
      onChange: () => {},
    });

    const restorePromise = ctrl.restoreSession();
    const loggedIn = await ctrl.login('valid-key');
    expect(loggedIn).toBe(true);

    // Late 401 from initial restoreSession must not clear the fresh login
    restoreDeferred.resolve(jsonResponse({ error: 'Expired' }, 401));
    await restorePromise;

    expect(ctrl.getState().authenticated).toBe(true);
    expect(ctrl.getState().token).toBe('new_tok');

    // handleUnauthorized clears state and sets error
    ctrl.handleUnauthorized();
    expect(ctrl.getState().authenticated).toBe(false);
    expect(ctrl.getState().token).toBeNull();
    expect(ctrl.getState().error).toContain('expired');

    // Login again and logout revokes on server
    await ctrl.login('valid-key');
    await ctrl.logout();
    expect(ctrl.getState().authenticated).toBe(false);
    expect(logoutCalls).toEqual(['Bearer new_tok']);
  });

  it('handles network error during restoreSession without throwing', async () => {
    const storage = createMemoryStorage({ plexus_organizer_token: 'stored_tok' });
    const ctrl = new OrganizerAuthController({
      apiBase: 'http://127.0.0.1:3001',
      storage,
      fetchFn: async () => {
        throw new Error('Network down');
      },
      onChange: () => {},
    });

    await ctrl.restoreSession();
    expect(ctrl.getState().authenticated).toBe(false);
    expect(ctrl.getState().checking).toBe(false);
  });
});
