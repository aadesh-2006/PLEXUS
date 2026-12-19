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

  it('responds to GET /health with ok status', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
      }),
    );

    const response = await app.fastify.inject({
      method: 'GET',
      url: '/health',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; service: string; venueId: string };
    expect(body.status).toBe('ok');
    expect(body.service).toBe('plexus-server');
    expect(body.venueId).toBe('frostlight-winter-2026');
  });

  it('accepts WebSocket connections and replies to heartbeat ping', async () => {
    app = buildApp(
      loadServerConfig({
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
      }),
    );

    const address = await app.fastify.listen({ port: 0, host: '127.0.0.1' });
    const wsUrl = address.replace('http://', 'ws://') + '/ws';

    const messages = await new Promise<Array<{ type: string }>>((resolve, reject) => {
      const received: Array<{ type: string }> = [];
      const client = new WebSocket(wsUrl);

      client.on('error', reject);
      client.on('open', () => {
        client.send(JSON.stringify({ type: 'ping' }));
      });
      client.on('message', (data) => {
        received.push(JSON.parse(data.toString()) as { type: string });
        if (received.length === 2) {
          client.close();
          resolve(received);
        }
      });
    });

    expect(messages[0]?.type).toBe('connected');
    expect(messages[1]?.type).toBe('pong');
  });
});
