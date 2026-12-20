import { describe, expect, it } from 'vitest';
import {
  createBrowserLocationProvider,
  LocationSharingController,
  type GeolocationLike,
} from '@plexus/client-core';
import type { Position } from '@capacitor/geolocation';
import {
  createCapacitorLocationProvider,
  type CapacitorGeolocationPlugin,
} from '../adapters/capacitorLocationProvider';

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

describe('createCapacitorLocationProvider', () => {
  it('handles permission granted, denied, and unavailable GPS errors', async () => {
    let watchCb: ((pos: Position | null, err?: unknown) => void) | undefined;
    let clearedIds: string[] = [];

    const grantedPlugin: CapacitorGeolocationPlugin = {
      checkPermissions: async () => ({ location: 'prompt', coarseLocation: 'prompt' }),
      requestPermissions: async () => ({ location: 'granted', coarseLocation: 'granted' }),
      watchPosition: async (_opts, cb) => {
        watchCb = cb;
        return 'cap-watch-1';
      },
      clearWatch: async ({ id }) => {
        clearedIds.push(id);
      },
    };

    const provider = createCapacitorLocationProvider(grantedPlugin);
    expect(await provider.ensurePermission?.()).toBe('granted');

    const samples: number[] = [];
    const errors: string[] = [];
    const handle = await provider.startWatch(
      (s) => samples.push(s.latitude),
      (e) => errors.push(e.code),
    );

    watchCb?.({
      timestamp: Date.now(),
      coords: {
        latitude: 45.4202,
        longitude: -75.695,
        accuracy: 7,
        altitude: null,
        altitudeAccuracy: null,
        heading: 45,
        speed: 1.2,
      },
    });
    watchCb?.(null, new Error('Location services disabled / unavailable'));
    expect(samples).toEqual([45.4202]);
    expect(errors).toEqual(['position_unavailable']);

    await handle.stop();
    expect(clearedIds).toEqual(['cap-watch-1']);

    const deniedPlugin: CapacitorGeolocationPlugin = {
      ...grantedPlugin,
      checkPermissions: async () => ({ location: 'denied', coarseLocation: 'denied' }),
      requestPermissions: async () => ({ location: 'denied', coarseLocation: 'denied' }),
    };
    const deniedProvider = createCapacitorLocationProvider(deniedPlugin);
    expect(await deniedProvider.ensurePermission?.()).toBe('denied');
  });

  it('clears async watcher immediately and ignores late callbacks if Stop Sharing happens while watchPosition is pending', async () => {
    const watchDeferred = createDeferred<string>();
    let watchCb: ((pos: Position | null, err?: unknown) => void) | undefined;
    const clearedIds: string[] = [];
    const stopTokenCalls: string[] = [];
    const livePostCalls: number[] = [];

    const plugin: CapacitorGeolocationPlugin = {
      checkPermissions: async () => ({ location: 'granted', coarseLocation: 'granted' }),
      requestPermissions: async () => ({ location: 'granted', coarseLocation: 'granted' }),
      watchPosition: async (_opts, cb) => {
        watchCb = cb;
        return watchDeferred.promise;
      },
      clearWatch: async ({ id }) => {
        clearedIds.push(id);
      },
    };

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/join')) {
        return jsonResponse({ attendeeId: 'att_cap_1', sessionToken: 'tok_cap_1' });
      }
      if (url.endsWith('/api/locations/stop')) {
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
        stopTokenCalls.push(auth);
        return jsonResponse({ stopped: true, removed: true, sessionRevoked: true });
      }
      if (url.endsWith('/api/locations/live')) {
        livePostCalls.push(1);
        return jsonResponse({ accepted: true });
      }
      return jsonResponse({}, 404);
    };

    const controller = new LocationSharingController({
      eventId: 'frostlight-winter-2026',
      apiBase: 'http://192.168.1.42:3001',
      locationProvider: createCapacitorLocationProvider(plugin),
      fetchFn: mockFetch,
      onChange: () => {},
    });

    const startPromise = controller.startSharing();
    // Wait a microtask so /join finishes and startWatch() is awaiting watchDeferred
    await new Promise((r) => setTimeout(r, 10));

    // User taps Stop Sharing before native watchPosition resolves
    await controller.stopSharing();
    expect(stopTokenCalls).toEqual(['Bearer tok_cap_1']);
    expect(controller.getState().status).toBe('idle');

    // Now native watchPosition resolves late with watch-99
    watchDeferred.resolve('watch-99');
    await startPromise;

    expect(clearedIds).toEqual(['watch-99']);

    // A late location callback from watch-99 must NOT restart sharing or post
    watchCb?.({
      timestamp: Date.now(),
      coords: {
        latitude: 45.4202,
        longitude: -75.695,
        accuracy: 8,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
      },
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(controller.getState().status).toBe('idle');
    expect(livePostCalls.length).toBe(0);
  });

  it('revokes token on permission denial and creates a fresh session on retry', async () => {
    let joinCount = 0;
    const stopTokens: string[] = [];

    const plugin: CapacitorGeolocationPlugin = {
      checkPermissions: async () => ({
        location: joinCount === 1 ? 'denied' : 'granted',
        coarseLocation: joinCount === 1 ? 'denied' : 'granted',
      }),
      requestPermissions: async () => ({
        location: joinCount === 1 ? 'denied' : 'granted',
        coarseLocation: joinCount === 1 ? 'denied' : 'granted',
      }),
      watchPosition: async () => 'watch-retry',
      clearWatch: async () => {},
    };

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/join')) {
        joinCount += 1;
        return jsonResponse({ attendeeId: `att_${joinCount}`, sessionToken: `tok_${joinCount}` });
      }
      if (url.endsWith('/api/locations/stop')) {
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
        stopTokens.push(auth);
        return jsonResponse({ stopped: true, removed: false, sessionRevoked: true });
      }
      return jsonResponse({}, 404);
    };

    // First attempt: permission denied at ensurePermission before /join
    joinCount = 1;
    const controller = new LocationSharingController({
      eventId: 'frostlight-winter-2026',
      apiBase: 'http://192.168.1.42:3001',
      locationProvider: createCapacitorLocationProvider(plugin),
      fetchFn: mockFetch,
      onChange: () => {},
    });

    await controller.startSharing();
    expect(controller.getState().status).toBe('denied');
    expect(controller.getSessionToken()).toBeNull();

    // Retry when permission is granted -> joins and gets fresh token
    joinCount = 0;
    await controller.startSharing();
    expect(controller.getSessionToken()).toBe('tok_1');
    expect(stopTokens).toEqual([]);
  });

  it('keeps browser geolocation provider working with LocationSharingController', async () => {
    let successCb: ((pos: GeolocationPosition) => void) | undefined;
    let cleared = false;

    const geo: GeolocationLike = {
      watchPosition: (success) => {
        successCb = success;
        return 7;
      },
      clearWatch: () => {
        cleared = true;
      },
    };

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/join')) {
        return jsonResponse({ attendeeId: 'att_browser', sessionToken: 'tok_browser' });
      }
      if (url.endsWith('/api/locations/live')) {
        return jsonResponse({
          accepted: true,
          location: {
            attendeeId: 'att_browser',
            eventId: 'frostlight-winter-2026',
            x: 200,
            y: 150,
            insideVenueBounds: true,
            geoConfigured: true,
            accuracyMeters: 12,
            timestamp: new Date().toISOString(),
            source: 'live',
          },
        });
      }
      if (url.endsWith('/api/locations/stop')) {
        return jsonResponse({ stopped: true, removed: true, sessionRevoked: true });
      }
      return jsonResponse({}, 404);
    };

    const controller = new LocationSharingController({
      eventId: 'frostlight-winter-2026',
      apiBase: 'http://127.0.0.1:3001',
      locationProvider: createBrowserLocationProvider(geo),
      fetchFn: mockFetch,
      onChange: () => {},
    });

    await controller.startSharing();
    successCb?.({
      coords: {
        latitude: 45.4202,
        longitude: -75.695,
        accuracy: 12,
        heading: null,
        speed: null,
        altitude: null,
        altitudeAccuracy: null,
        toJSON: () => ({}),
      },
      timestamp: Date.now(),
      toJSON: () => ({}),
    });
    await new Promise((r) => setTimeout(r, 15));

    expect(controller.getState().status).toBe('sharing');
    await controller.stopSharing();
    expect(cleared).toBe(true);
    expect(controller.getState().status).toBe('idle');
  });
});
