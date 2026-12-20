import { describe, expect, it } from 'vitest';
import {
  LocationSharingController,
  mapGeolocationError,
  type CleanupErrorInfo,
  type GeolocationLike,
  type LocationProvider,
  type LocationSample,
  type LocationSharingSnapshot,
} from '../index.js';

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

describe('mapGeolocationError', () => {
  it('maps permission denied (code 1) to denied status', () => {
    const result = mapGeolocationError({ code: 1, message: 'User denied Geolocation' });
    expect(result.status).toBe('denied');
    expect(result.message).toContain('permission was denied');
  });

  it('maps position unavailable (code 2) and timeout (code 3) to error status', () => {
    const unavail = mapGeolocationError({ code: 2, message: 'Position unavailable' });
    expect(unavail.status).toBe('error');

    const timeout = mapGeolocationError({ code: 3, message: 'Timeout' });
    expect(timeout.status).toBe('error');
    expect(timeout.message).toContain('timed out');
  });
});

describe('LocationSharingController consent & session lifecycle', () => {
  it('revokes token, clears local identity, ignores stale callbacks on permission denial, and creates a fresh session on retry', async () => {
    let latestState: LocationSharingSnapshot | null = null;
    let watchSuccess: ((pos: GeolocationPosition) => void) | undefined;
    let watchError: ((err: GeolocationPositionError) => void) | undefined;
    let clearCalls = 0;
    let nextWatchId = 1;

    const geo: GeolocationLike = {
      watchPosition: (success, error) => {
        watchSuccess = success;
        watchError = error;
        return nextWatchId++;
      },
      clearWatch: () => {
        clearCalls += 1;
      },
    };

    const calls: Array<{ url: string; auth?: string }> = [];
    let joinCounter = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      calls.push({ url, auth });

      if (url.endsWith('/join')) {
        joinCounter += 1;
        return jsonResponse({
          attendeeId: `att_${joinCounter}`,
          sessionToken: `tok_${joinCounter}`,
        });
      }
      if (url.endsWith('/api/locations/stop')) {
        return jsonResponse({ stopped: true, removed: false, sessionRevoked: true });
      }
      if (url.endsWith('/api/locations/live')) {
        return jsonResponse({
          accepted: true,
          location: {
            attendeeId: `att_${joinCounter}`,
            eventId: 'frostlight-winter-2026',
            x: 200,
            y: 150,
            insideVenueBounds: true,
            geoConfigured: true,
            accuracyMeters: 10,
            timestamp: new Date().toISOString(),
            source: 'live',
          },
        });
      }
      return jsonResponse({}, 404);
    };

    const controller = new LocationSharingController({
      eventId: 'frostlight-winter-2026',
      apiBase: 'http://127.0.0.1:3001',
      geolocation: geo,
      fetchFn: mockFetch,
      onChange: (snap) => {
        latestState = snap;
      },
    });

    await controller.startSharing();
    expect(controller.getSessionToken()).toBe('tok_1');
    expect(controller.getState().attendeeId).toBe('att_1');

    // Simulate browser geolocation permission denial
    watchError!({ code: 1, message: 'Permission denied' } as GeolocationPositionError);
    await new Promise((r) => setTimeout(r, 10));

    expect(clearCalls).toBe(1);
    expect(controller.getSessionToken()).toBeNull();
    expect(controller.getState().status).toBe('denied');
    expect(controller.getState().attendeeId).toBeNull();
    expect(calls).toContainEqual({
      url: 'http://127.0.0.1:3001/api/locations/stop',
      auth: 'Bearer tok_1',
    });

    // Stale position callback from watcher 1 must be ignored after denial
    const staleSuccess = watchSuccess!;
    staleSuccess({
      coords: {
        latitude: 45.4202,
        longitude: -75.695,
        accuracy: 10,
        heading: null,
        speed: null,
        altitude: null,
        altitudeAccuracy: null,
        toJSON: () => ({}),
      },
      timestamp: Date.now(),
      toJSON: () => ({}),
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(controller.getState().status).toBe('denied');
    expect(calls.filter((c) => c.url.endsWith('/api/locations/live')).length).toBe(0);

    // Retry creates a fresh session (tok_2 / att_2)
    await controller.startSharing();
    expect(controller.getSessionToken()).toBe('tok_2');
    expect(controller.getState().attendeeId).toBe('att_2');
    expect(latestState).not.toBeNull();
    expect(joinCounter).toBe(2);
  });

  it('revokes orphaned token if stopSharing is called while /join is pending', async () => {
    const joinDeferred = createDeferred<Response>();
    const stopCalls: string[] = [];

    const geo: GeolocationLike = {
      watchPosition: () => 1,
      clearWatch: () => {},
    };

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/join')) {
        return joinDeferred.promise;
      }
      if (url.endsWith('/api/locations/stop')) {
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
        stopCalls.push(auth);
        return jsonResponse({ stopped: true, removed: false, sessionRevoked: true });
      }
      return jsonResponse({}, 404);
    };

    const controller = new LocationSharingController({
      eventId: 'frostlight-winter-2026',
      apiBase: 'http://127.0.0.1:3001',
      geolocation: geo,
      fetchFn: mockFetch,
      onChange: () => {},
    });

    const startPromise = controller.startSharing();
    await controller.stopSharing();

    // Now the pending /join resolves late
    joinDeferred.resolve(jsonResponse({ attendeeId: 'att_late', sessionToken: 'tok_late' }));
    await startPromise;

    expect(controller.getSessionToken()).toBeNull();
    expect(controller.getState().status).toBe('idle');
    expect(stopCalls).toEqual(['Bearer tok_late']);
  });

  it('does not revoke a newer session when an older /join finishes late', async () => {
    const firstJoin = createDeferred<Response>();
    const secondJoin = createDeferred<Response>();
    const stopCalls: string[] = [];
    let joinIndex = 0;

    const geo: GeolocationLike = {
      watchPosition: () => 1,
      clearWatch: () => {},
    };

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/join')) {
        joinIndex += 1;
        return joinIndex === 1 ? firstJoin.promise : secondJoin.promise;
      }
      if (url.endsWith('/api/locations/stop')) {
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
        stopCalls.push(auth);
        return jsonResponse({ stopped: true, removed: false, sessionRevoked: true });
      }
      return jsonResponse({}, 404);
    };

    const controller = new LocationSharingController({
      eventId: 'frostlight-winter-2026',
      apiBase: 'http://127.0.0.1:3001',
      geolocation: geo,
      fetchFn: mockFetch,
      onChange: () => {},
    });

    const firstStart = controller.startSharing();
    const secondStart = controller.startSharing();

    secondJoin.resolve(jsonResponse({ attendeeId: 'att_new', sessionToken: 'tok_new' }));
    await secondStart;
    expect(controller.getSessionToken()).toBe('tok_new');

    // Now the older /join resolves late: must revoke tok_old, NOT tok_new
    firstJoin.resolve(jsonResponse({ attendeeId: 'att_old', sessionToken: 'tok_old' }));
    await firstStart;

    expect(controller.getSessionToken()).toBe('tok_new');
    expect(controller.getState().attendeeId).toBe('att_new');
    expect(stopCalls).toEqual(['Bearer tok_old']);
  });

  it('disposes active sharing by stopping watcher, revoking token, and preventing post-dispose callbacks or state updates', async () => {
    let successCb: ((pos: GeolocationPosition) => void) | undefined;
    let clearCalls = 0;
    let onChangeAfterDispose = 0;
    let disposed = false;
    const stopCalls: string[] = [];
    const liveCalls: number[] = [];

    const geo: GeolocationLike = {
      watchPosition: (success) => {
        successCb = success;
        return 11;
      },
      clearWatch: () => {
        clearCalls += 1;
      },
    };

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/join')) {
        return jsonResponse({ attendeeId: 'att_disp', sessionToken: 'tok_disp' });
      }
      if (url.endsWith('/api/locations/stop')) {
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
        stopCalls.push(auth);
        return jsonResponse({ stopped: true, removed: true, sessionRevoked: true });
      }
      if (url.endsWith('/api/locations/live')) {
        liveCalls.push(1);
        return jsonResponse({ accepted: true });
      }
      return jsonResponse({}, 404);
    };

    const controller = new LocationSharingController({
      eventId: 'frostlight-winter-2026',
      apiBase: 'http://127.0.0.1:3001',
      geolocation: geo,
      fetchFn: mockFetch,
      onChange: () => {
        if (disposed) onChangeAfterDispose += 1;
      },
    });

    await controller.startSharing();
    expect(controller.getSessionToken()).toBe('tok_disp');

    disposed = true;
    controller.dispose();
    await new Promise((r) => setTimeout(r, 15));

    expect(clearCalls).toBe(1);
    expect(controller.getSessionToken()).toBeNull();
    expect(stopCalls).toEqual(['Bearer tok_disp']);
    expect(onChangeAfterDispose).toBe(0);

    // Late geolocation callback after dispose must neither emit nor post
    successCb?.({
      coords: {
        latitude: 45.4202,
        longitude: -75.695,
        accuracy: 10,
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
    expect(liveCalls.length).toBe(0);
    expect(onChangeAfterDispose).toBe(0);
  });

  it('clears late native watcher and revokes token if disposed while watch registration is pending', async () => {
    const watchDeferred = createDeferred<{ stop: () => Promise<void> }>();
    let lateStopped = false;
    let lateSampleCb: ((sample: LocationSample) => void) | undefined;
    const stopCalls: string[] = [];
    const liveCalls: number[] = [];

    const provider: LocationProvider = {
      isAvailable: () => true,
      startWatch: async (onLocation) => {
        lateSampleCb = onLocation;
        return watchDeferred.promise;
      },
    };

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/join')) {
        return jsonResponse({ attendeeId: 'att_pend', sessionToken: 'tok_pend' });
      }
      if (url.endsWith('/api/locations/stop')) {
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
        stopCalls.push(auth);
        return jsonResponse({ stopped: true, removed: false, sessionRevoked: true });
      }
      if (url.endsWith('/api/locations/live')) {
        liveCalls.push(1);
        return jsonResponse({ accepted: true });
      }
      return jsonResponse({}, 404);
    };

    const controller = new LocationSharingController({
      eventId: 'frostlight-winter-2026',
      apiBase: 'http://127.0.0.1:3001',
      locationProvider: provider,
      fetchFn: mockFetch,
      onChange: () => {},
    });

    const startPromise = controller.startSharing();
    await new Promise((r) => setTimeout(r, 10));

    controller.dispose();
    watchDeferred.resolve({
      stop: async () => {
        lateStopped = true;
      },
    });
    await startPromise;
    await new Promise((r) => setTimeout(r, 10));

    expect(lateStopped).toBe(true);
    expect(stopCalls).toEqual(['Bearer tok_pend']);

    lateSampleCb?.({
      latitude: 45.4202,
      longitude: -75.695,
      accuracyMeters: 10,
      timestampMs: Date.now(),
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(liveCalls.length).toBe(0);
  });

  it('detects non-2xx revocation responses without restoring sharing state', async () => {
    const cleanupErrors: CleanupErrorInfo[] = [];

    const geo: GeolocationLike = {
      watchPosition: () => 5,
      clearWatch: () => {},
    };

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/join')) {
        return jsonResponse({ attendeeId: 'att_err', sessionToken: 'tok_err' });
      }
      if (url.endsWith('/api/locations/stop')) {
        return jsonResponse({ error: 'Internal server error' }, 500);
      }
      return jsonResponse({}, 404);
    };

    const controller = new LocationSharingController({
      eventId: 'frostlight-winter-2026',
      apiBase: 'http://127.0.0.1:3001',
      geolocation: geo,
      fetchFn: mockFetch,
      onChange: () => {},
      onCleanupError: (info) => cleanupErrors.push(info),
    });

    await controller.startSharing();
    await controller.stopSharing();

    expect(controller.getState().status).toBe('idle');
    expect(controller.getSessionToken()).toBeNull();
    expect(controller.getLastCleanupError()).toContain('500');
    expect(cleanupErrors).toEqual([
      { status: 500, message: 'Session revocation failed with HTTP 500.' },
    ]);
  });
});
