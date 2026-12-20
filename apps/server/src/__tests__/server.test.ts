import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { buildApp, type AppInstance } from '../app.js';
import { loadServerConfig } from '../config.js';

describe('PLEXUS server', () => {
  let app: AppInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.fastify.close();
      app = null;
    }
  });

  it('responds to GET /health with simulation status', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
      }),
    );

    const response = await app.fastify.inject({
      method: 'GET',
      url: '/health',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      status: string;
      service: string;
      venueId: string;
      running: boolean;
      tick: number;
    };
    expect(body.status).toBe('ok');
    expect(body.service).toBe('plexus-server');
    expect(body.venueId).toBe('frostlight-winter-2026');
    expect(body.running).toBe(false);
    expect(body.tick).toBe(0);
  });

  it('supports HTTP simulation start, pause, reset, and population endpoints', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
        SIM_TICK_MS: '100',
        SIM_POPULATION: '200',
      }),
    );

    const initialRes = await app.fastify.inject({ method: 'GET', url: '/api/simulation' });
    expect(initialRes.statusCode).toBe(200);
    expect(initialRes.json().population).toBe(200);

    const badPop = await app.fastify.inject({
      method: 'POST',
      url: '/api/simulation/population',
      payload: { population: 5 },
    });
    expect(badPop.statusCode).toBe(400);

    const popRes = await app.fastify.inject({
      method: 'POST',
      url: '/api/simulation/population',
      payload: { population: 280 },
    });
    expect(popRes.statusCode).toBe(200);
    expect(popRes.json().snapshot.totalAgents).toBe(280);

    const startRes = await app.fastify.inject({ method: 'POST', url: '/api/simulation/start' });
    expect(startRes.statusCode).toBe(200);
    expect(startRes.json().running).toBe(true);

    await new Promise((r) => setTimeout(r, 260));

    const pauseRes = await app.fastify.inject({ method: 'POST', url: '/api/simulation/pause' });
    expect(pauseRes.statusCode).toBe(200);
    const pausedTick = pauseRes.json().snapshot.tick as number;
    expect(pausedTick).toBeGreaterThan(0);

    const resetRes = await app.fastify.inject({ method: 'POST', url: '/api/simulation/reset' });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.json().running).toBe(false);
    expect(resetRes.json().snapshot.tick).toBe(0);
  });

  it('delivers initial snapshot, broadcasts advancing ticks, and validates WS messages', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        SIM_AUTO_START: 'false',
        SIM_TICK_MS: '100',
        SIM_POPULATION: '100',
      }),
    );

    const address = await app.fastify.listen({ port: 0, host: '127.0.0.1' });
    const wsUrl = address.replace('http://', 'ws://') + '/ws';

    const result = await new Promise<{
      initialType: string;
      initialTick: number;
      pongType: string;
      errorType: string;
      advancedTick: number;
    }>((resolve, reject) => {
      const client = new WebSocket(wsUrl);
      let initialType = '';
      let initialTick = -1;
      let pongType = '';
      let errorType = '';

      client.on('error', reject);
      client.on('open', () => {
        client.send(JSON.stringify({ type: 'ping' }));
        client.send(JSON.stringify({ type: 'invalid_action' }));
        client.send(JSON.stringify({ type: 'control', action: 'start' }));
      });

      client.on('message', (data) => {
        const msg = JSON.parse(data.toString()) as {
          type: string;
          snapshot?: { tick: number };
        };
        if (msg.type === 'snapshot' && initialType === '') {
          initialType = msg.type;
          initialTick = msg.snapshot?.tick ?? -1;
        } else if (msg.type === 'pong') {
          pongType = msg.type;
        } else if (msg.type === 'error') {
          errorType = msg.type;
        } else if (msg.type === 'snapshot' && (msg.snapshot?.tick ?? 0) >= 2) {
          client.close();
          resolve({
            initialType,
            initialTick,
            pongType,
            errorType,
            advancedTick: msg.snapshot?.tick ?? 0,
          });
        }
      });
    });

    expect(result.initialType).toBe('snapshot');
    expect(result.initialTick).toBe(0);
    expect(result.pongType).toBe('pong');
    expect(result.errorType).toBe('error');
    expect(result.advancedTick).toBeGreaterThanOrEqual(2);
  });
});
