import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { WINTER_FESTIVAL_VENUE } from '@plexus/engine';
import { buildApp, type AppInstance } from '../app.js';
import { loadServerConfig } from '../config.js';
import { SessionService } from '../sessionService.js';

describe('Phase 0.5 deployment hardening', () => {
  let app: AppInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.fastify.close();
      app = null;
    }
  });

  it('uses trustProxyHops=1 for independent per-IP buckets and blocks spoofed X-Forwarded-For bypasses', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
        ORGANIZER_ACCESS_KEY: 'proxy-test-key',
        LOGIN_RATE_LIMIT_MAX: '2',
        TRUST_PROXY_HOPS: '1',
      }),
    );

    // Client A (203.0.113.10) uses 2 attempts -> 3rd is rate-limited (429)
    for (let i = 0; i < 2; i++) {
      const res = await app.fastify.inject({
        method: 'POST',
        url: '/api/organizer/login',
        headers: { 'x-forwarded-for': '203.0.113.10' },
        payload: { accessKey: 'wrong' },
      });
      expect(res.statusCode).toBe(401);
    }

    // Spoofed leftmost IP with real rightmost IP 203.0.113.10 must still be rate-limited
    const spoofed = await app.fastify.inject({
      method: 'POST',
      url: '/api/organizer/login',
      headers: { 'x-forwarded-for': '198.51.100.99, 203.0.113.10' },
      payload: { accessKey: 'proxy-test-key' },
    });
    expect(spoofed.statusCode).toBe(429);

    // Distinct Client B (203.0.113.11) has an independent bucket and succeeds
    const clientB = await app.fastify.inject({
      method: 'POST',
      url: '/api/organizer/login',
      headers: { 'x-forwarded-for': '203.0.113.11' },
      payload: { accessKey: 'proxy-test-key' },
    });
    expect(clientB.statusCode).toBe(200);
  });

  it('enforces WebSocket origin allowlist while allowing absent Origin for non-browser clients', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
        CORS_ORIGIN: 'https://plexus-organizer.onrender.com,https://plexus-attendee.onrender.com',
      }),
    );

    const address = await app.fastify.listen({ port: 0, host: '127.0.0.1' });
    const wsUrl = address.replace('http://', 'ws://') + '/ws';

    // 1. Allowed Origin connects
    const allowedType = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(wsUrl, {
        headers: { Origin: 'https://plexus-organizer.onrender.com' },
      });
      ws.on('error', reject);
      ws.on('message', (d) => {
        const msg = JSON.parse(d.toString()) as { type: string };
        ws.close();
        resolve(msg.type);
      });
    });
    expect(allowedType).toBe('snapshot');

    // 2. Disallowed Origin is rejected with 403
    const rejectedStatus = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(wsUrl, {
        headers: { Origin: 'https://evil.example' },
      });
      ws.on('error', () => {
        // Expected when server rejects the upgrade with 403
      });
      ws.on('unexpected-response', (_req, res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      ws.on('open', () => {
        ws.close();
        reject(new Error('Disallowed origin should not connect'));
      });
    });
    expect(rejectedStatus).toBe(403);

    // 3. Absent Origin (non-browser client) connects
    const nonBrowserType = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      ws.on('error', reject);
      ws.on('message', (d) => {
        const msg = JSON.parse(d.toString()) as { type: string };
        ws.close();
        resolve(msg.type);
      });
    });
    expect(nonBrowserType).toBe('snapshot');
  });

  it('does not return Access-Control-Allow-Origin for disallowed or absent origins', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
        CORS_ORIGIN: 'https://plexus-organizer.onrender.com',
      }),
    );

    const allowedPreflight = await app.fastify.inject({
      method: 'OPTIONS',
      url: '/api/simulation',
      headers: { origin: 'https://plexus-organizer.onrender.com' },
    });
    expect(allowedPreflight.statusCode).toBe(204);
    expect(allowedPreflight.headers['access-control-allow-origin']).toBe(
      'https://plexus-organizer.onrender.com',
    );

    const disallowedPreflight = await app.fastify.inject({
      method: 'OPTIONS',
      url: '/api/simulation',
      headers: { origin: 'https://evil.example' },
    });
    expect(disallowedPreflight.statusCode).toBe(403);
    expect(disallowedPreflight.headers['access-control-allow-origin']).toBeUndefined();

    const disallowedGet = await app.fastify.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://evil.example' },
    });
    expect(disallowedGet.statusCode).toBe(200);
    expect(disallowedGet.headers['access-control-allow-origin']).toBeUndefined();

    const noOriginGet = await app.fastify.inject({
      method: 'GET',
      url: '/health',
    });
    expect(noOriginGet.statusCode).toBe(200);
    expect(noOriginGet.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('expires abandoned attendee sessions while preserving active touched sessions', () => {
    let nowMs = 1_000_000;
    const service = new SessionService(WINTER_FESTIVAL_VENUE.id, {
      ttlMs: 5000,
      nowFn: () => nowMs,
    });

    const abandoned = service.joinEvent(WINTER_FESTIVAL_VENUE.id)!;
    const active = service.joinEvent(WINTER_FESTIVAL_VENUE.id)!;

    // Advance 3s and touch active session
    nowMs += 3000;
    service.touchSession(active.sessionToken);

    // Advance another 3s (6s total): abandoned expired, active still valid (extended to +8s)
    nowMs += 3000;
    expect(service.pruneExpired()).toBe(1);
    expect(service.resolveSession(abandoned.sessionToken)).toBeNull();
    expect(service.resolveSession(active.sessionToken)).not.toBeNull();

    // Advance past active's extended TTL
    nowMs += 6000;
    expect(service.resolveSession(active.sessionToken)).toBeNull();
  });
});
