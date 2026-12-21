import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { WINTER_FESTIVAL_VENUE } from '@plexus/engine';
import { buildApp, type AppInstance } from '../app.js';
import { loadServerConfig } from '../config.js';
import { OrganizerAuthService } from '../organizerAuthService.js';

describe('Organizer control authentication', () => {
  let app: AppInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.fastify.close();
      app = null;
    }
  });

  it('rejects anonymous control requests with 401 and keeps public snapshots accessible', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
        ORGANIZER_ACCESS_KEY: 'org-key-123',
      }),
    );

    const endpoints = [
      { url: '/api/mode', payload: { mode: 'live' } },
      { url: '/api/simulation/start' },
      { url: '/api/simulation/pause' },
      { url: '/api/simulation/reset' },
      { url: '/api/simulation/population', payload: { population: 150 } },
    ];

    for (const ep of endpoints) {
      const res = await app.fastify.inject({
        method: 'POST',
        url: ep.url,
        ...(ep.payload ? { payload: ep.payload } : {}),
      });
      expect(res.statusCode).toBe(401);
    }

    // Public aggregate snapshot remains accessible
    const publicRes = await app.fastify.inject({ method: 'GET', url: '/api/simulation' });
    expect(publicRes.statusCode).toBe(200);
    expect(publicRes.json().snapshot.totalAgents).toBe(350);
  });

  it('rejects invalid credentials, blocks attendee tokens from organizer routes, and honors logout revocation', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
        ORGANIZER_ACCESS_KEY: 'correct-organizer-key',
      }),
    );

    // Invalid organizer credentials -> 401
    const badLogin = await app.fastify.inject({
      method: 'POST',
      url: '/api/organizer/login',
      payload: { accessKey: 'wrong-key' },
    });
    expect(badLogin.statusCode).toBe(401);

    // Attendee session token cannot perform organizer operations -> 401
    const joinRes = await app.fastify.inject({
      method: 'POST',
      url: `/api/events/${WINTER_FESTIVAL_VENUE.id}/join`,
    });
    const attendeeSession = joinRes.json() as { sessionToken: string };

    const attendeeModeAttempt = await app.fastify.inject({
      method: 'POST',
      url: '/api/mode',
      headers: { authorization: `Bearer ${attendeeSession.sessionToken}` },
      payload: { mode: 'live' },
    });
    expect(attendeeModeAttempt.statusCode).toBe(401);

    // Valid organizer login -> 200 and can switch mode
    const loginRes = await app.fastify.inject({
      method: 'POST',
      url: '/api/organizer/login',
      payload: { accessKey: 'correct-organizer-key' },
    });
    expect(loginRes.statusCode).toBe(200);
    const { token } = loginRes.json() as { token: string };

    const sessionCheck = await app.fastify.inject({
      method: 'GET',
      url: '/api/organizer/session',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(sessionCheck.statusCode).toBe(200);
    expect(sessionCheck.json().authenticated).toBe(true);

    const modeRes = await app.fastify.inject({
      method: 'POST',
      url: '/api/mode',
      headers: { authorization: `Bearer ${token}` },
      payload: { mode: 'live' },
    });
    expect(modeRes.statusCode).toBe(200);
    expect(modeRes.json().mode).toBe('live');

    // Logout revokes token -> subsequent control requests return 401
    const logoutRes = await app.fastify.inject({
      method: 'POST',
      url: '/api/organizer/logout',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logoutRes.statusCode).toBe(200);
    expect(logoutRes.json().revoked).toBe(true);

    const afterLogout = await app.fastify.inject({
      method: 'POST',
      url: '/api/simulation/start',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('returns 503 on login when ORGANIZER_ACCESS_KEY is not configured', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
      }),
    );

    const res = await app.fastify.inject({
      method: 'POST',
      url: '/api/organizer/login',
      payload: { accessKey: 'anything' },
    });
    expect(res.statusCode).toBe(503);
  });

  it('rejects expired organizer sessions and revokes them', () => {
    let nowMs = 1_000_000;
    const auth = new OrganizerAuthService({
      accessKey: 'ttl-test-key',
      ttlMs: 5000,
      nowFn: () => nowMs,
    });

    const session = auth.authenticate('ttl-test-key');
    expect(session).not.toBeNull();
    expect(auth.resolveSession(session!.sessionToken)).not.toBeNull();

    nowMs += 6000;
    expect(auth.resolveSession(session!.sessionToken)).toBeNull();

    // Even if time rolled back, expired session was revoked on lookup
    nowMs = 1_000_000;
    expect(auth.resolveSession(session!.sessionToken)).toBeNull();
  });

  it('rejects unauthorized WebSocket control messages while still delivering public snapshots', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
        ORGANIZER_ACCESS_KEY: 'ws-auth-key',
      }),
    );

    const address = await app.fastify.listen({ port: 0, host: '127.0.0.1' });
    const wsUrl = address.replace('http://', 'ws://') + '/ws';

    const messages = await new Promise<Array<{ type: string; code?: string }>>((resolve, reject) => {
      const received: Array<{ type: string; code?: string }> = [];
      const client = new WebSocket(wsUrl);

      client.on('error', reject);
      client.on('open', () => {
        client.send(JSON.stringify({ type: 'control', action: 'start' }));
        client.send(JSON.stringify({ type: 'set_mode', mode: 'live' }));
      });
      client.on('message', (raw) => {
        received.push(JSON.parse(raw.toString()) as { type: string; code?: string });
        if (received.length >= 3) {
          client.close();
          resolve(received);
        }
      });
    });

    expect(messages[0]?.type).toBe('snapshot');
    expect(messages[1]).toMatchObject({ type: 'error', code: 'UNAUTHORIZED' });
    expect(messages[2]).toMatchObject({ type: 'error', code: 'UNAUTHORIZED' });
    expect(app.simulationService.getState().running).toBe(false);
    expect(app.simulationService.getMode()).toBe('simulation');
  });

  it('rate limits POST /api/organizer/login and POST /api/events/:eventId/join with HTTP 429 without limiting public snapshots', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
        ORGANIZER_ACCESS_KEY: 'rate-limit-secret',
        LOGIN_RATE_LIMIT_MAX: '2',
        JOIN_RATE_LIMIT_MAX: '3',
      }),
    );

    // 2 login attempts allowed, 3rd returns 429
    const login1 = await app.fastify.inject({
      method: 'POST',
      url: '/api/organizer/login',
      payload: { accessKey: 'wrong-1' },
    });
    expect(login1.statusCode).toBe(401);

    const login2 = await app.fastify.inject({
      method: 'POST',
      url: '/api/organizer/login',
      payload: { accessKey: 'wrong-2' },
    });
    expect(login2.statusCode).toBe(401);

    const login3 = await app.fastify.inject({
      method: 'POST',
      url: '/api/organizer/login',
      payload: { accessKey: 'rate-limit-secret' },
    });
    expect(login3.statusCode).toBe(429);
    expect((login3.json() as { error: string }).error).toContain('Too many requests');

    // 3 join attempts allowed, 4th returns 429
    for (let i = 0; i < 3; i++) {
      const joinOk = await app.fastify.inject({
        method: 'POST',
        url: `/api/events/${WINTER_FESTIVAL_VENUE.id}/join`,
      });
      expect(joinOk.statusCode).toBe(200);
    }

    const join4 = await app.fastify.inject({
      method: 'POST',
      url: `/api/events/${WINTER_FESTIVAL_VENUE.id}/join`,
    });
    expect(join4.statusCode).toBe(429);

    // Public snapshot endpoint remains unthrottled
    for (let i = 0; i < 5; i++) {
      const snap = await app.fastify.inject({ method: 'GET', url: '/api/simulation' });
      expect(snap.statusCode).toBe(200);
    }
  });
});
