import { afterEach, describe, expect, it } from 'vitest';
import { projectVenueToLatLng, WINTER_FESTIVAL_VENUE } from '@plexus/engine';
import { buildApp, type AppInstance } from '../app.js';
import { loadServerConfig } from '../config.js';

describe('Unified live & simulation pipeline', () => {
  let app: AppInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.fastify.close();
      app = null;
    }
  });

  it('ingests live locations via server-issued session, rejects spoofing & unauthorized reads, and stops cleanly', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
        SIM_POPULATION: '40',
        ORGANIZER_ACCESS_KEY: 'loc-test-org-key',
      }),
    );

    const orgLogin = await app.fastify.inject({
      method: 'POST',
      url: '/api/organizer/login',
      payload: { accessKey: 'loc-test-org-key' },
    });
    const orgToken = (orgLogin.json() as { token: string }).token;
    const orgHeaders = { authorization: `Bearer ${orgToken}` };

    const unknownJoin = await app.fastify.inject({
      method: 'POST',
      url: '/api/events/unknown-event/join',
    });
    expect(unknownJoin.statusCode).toBe(404);

    const joinA = await app.fastify.inject({
      method: 'POST',
      url: `/api/events/${WINTER_FESTIVAL_VENUE.id}/join`,
    });
    expect(joinA.statusCode).toBe(200);
    const sessionA = joinA.json() as { attendeeId: string; sessionToken: string };

    const joinB = await app.fastify.inject({
      method: 'POST',
      url: `/api/events/${WINTER_FESTIVAL_VENUE.id}/join`,
    });
    const sessionB = joinB.json() as { attendeeId: string; sessionToken: string };

    // Reject unauthenticated live update
    const unauthRes = await app.fastify.inject({
      method: 'POST',
      url: '/api/locations/live',
      payload: {
        latitude: 45.42,
        longitude: -75.69,
        accuracyMeters: 10,
      },
    });
    expect(unauthRes.statusCode).toBe(401);

    // Reject invalid coordinates
    const badCoords = await app.fastify.inject({
      method: 'POST',
      url: '/api/locations/live',
      headers: { authorization: `Bearer ${sessionA.sessionToken}` },
      payload: {
        latitude: 120,
        longitude: -75.69,
        accuracyMeters: 10,
        timestamp: new Date().toISOString(),
      },
    });
    expect(badCoords.statusCode).toBe(400);

    // Reject missing timestamp
    const missingTs = await app.fastify.inject({
      method: 'POST',
      url: '/api/locations/live',
      headers: { authorization: `Bearer ${sessionA.sessionToken}` },
      payload: {
        latitude: 45.421,
        longitude: -75.696,
        accuracyMeters: 10,
      },
    });
    expect(missingTs.statusCode).toBe(400);

    // Reject malformed timestamp
    const malformedTs = await app.fastify.inject({
      method: 'POST',
      url: '/api/locations/live',
      headers: { authorization: `Bearer ${sessionA.sessionToken}` },
      payload: {
        latitude: 45.421,
        longitude: -75.696,
        accuracyMeters: 10,
        timestamp: 'not-a-valid-timestamp',
      },
    });
    expect(malformedTs.statusCode).toBe(400);

    // Valid update: even if client sends a spoofed attendeeId, server binds to sessionA.attendeeId
    const inside = projectVenueToLatLng(WINTER_FESTIVAL_VENUE, 200, 150);
    const liveRes = await app.fastify.inject({
      method: 'POST',
      url: '/api/locations/live',
      headers: { authorization: `Bearer ${sessionA.sessionToken}` },
      payload: {
        attendeeId: 'spoofed-id',
        latitude: inside.latitude,
        longitude: inside.longitude,
        accuracyMeters: 9,
        timestamp: new Date().toISOString(),
      },
    });
    expect(liveRes.statusCode).toBe(200);
    expect(liveRes.json().location.attendeeId).toBe(sessionA.attendeeId);

    // Unauthorized access by attendee B to attendee A's location -> 403
    const forbiddenRead = await app.fastify.inject({
      method: 'GET',
      url: `/api/attendees/${sessionA.attendeeId}/location`,
      headers: { authorization: `Bearer ${sessionB.sessionToken}` },
    });
    expect(forbiddenRead.statusCode).toBe(403);

    // Self-read by attendee A -> 200
    const selfRead = await app.fastify.inject({
      method: 'GET',
      url: `/api/attendees/${sessionA.attendeeId}/location`,
      headers: { authorization: `Bearer ${sessionA.sessionToken}` },
    });
    expect(selfRead.statusCode).toBe(200);
    expect(selfRead.json().location.attendeeId).toBe(sessionA.attendeeId);

    // Switch to live mode: snapshot reflects 1 live attendee, 0 exposed agents, and does not mix simulation
    const modeLive = await app.fastify.inject({
      method: 'POST',
      url: '/api/mode',
      headers: orgHeaders,
      payload: { mode: 'live' },
    });
    expect(modeLive.statusCode).toBe(200);
    expect(modeLive.json().mode).toBe('live');
    expect(modeLive.json().snapshot.totalAgents).toBe(1);
    expect(modeLive.json().snapshot.agents).toEqual([]);

    // Stop sharing removes live location immediately and revokes session token
    const stopRes = await app.fastify.inject({
      method: 'POST',
      url: '/api/locations/stop',
      headers: { authorization: `Bearer ${sessionA.sessionToken}` },
    });
    expect(stopRes.statusCode).toBe(200);
    expect(stopRes.json().removed).toBe(true);
    expect(stopRes.json().sessionRevoked).toBe(true);

    // Revoked token cannot submit another location update
    const afterRevokeLive = await app.fastify.inject({
      method: 'POST',
      url: '/api/locations/live',
      headers: { authorization: `Bearer ${sessionA.sessionToken}` },
      payload: {
        latitude: inside.latitude,
        longitude: inside.longitude,
        accuracyMeters: 9,
        timestamp: new Date().toISOString(),
      },
    });
    expect(afterRevokeLive.statusCode).toBe(401);

    // Re-joining creates a usable new session token
    const rejoin = await app.fastify.inject({
      method: 'POST',
      url: `/api/events/${WINTER_FESTIVAL_VENUE.id}/join`,
    });
    expect(rejoin.statusCode).toBe(200);
    const sessionA2 = rejoin.json() as { attendeeId: string; sessionToken: string };
    expect(sessionA2.sessionToken).not.toBe(sessionA.sessionToken);

    const rejoinLive = await app.fastify.inject({
      method: 'POST',
      url: '/api/locations/live',
      headers: { authorization: `Bearer ${sessionA2.sessionToken}` },
      payload: {
        latitude: inside.latitude,
        longitude: inside.longitude,
        accuracyMeters: 9,
        timestamp: new Date().toISOString(),
      },
    });
    expect(rejoinLive.statusCode).toBe(200);

    // Clean up rejoin session
    await app.fastify.inject({
      method: 'POST',
      url: '/api/locations/stop',
      headers: { authorization: `Bearer ${sessionA2.sessionToken}` },
    });

    const afterStop = await app.fastify.inject({ method: 'GET', url: '/api/simulation' });
    expect(afterStop.json().snapshot.totalAgents).toBe(0);

    // Switch back to simulation mode -> synthetic population is intact
    const modeSim = await app.fastify.inject({
      method: 'POST',
      url: '/api/mode',
      headers: orgHeaders,
      payload: { mode: 'simulation' },
    });
    expect(modeSim.statusCode).toBe(200);
    expect(modeSim.json().snapshot.totalAgents).toBe(40);
    expect(modeSim.json().snapshot.agents.length).toBe(40);
  });
});
