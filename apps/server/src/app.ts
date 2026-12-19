import Fastify, { type FastifyInstance } from 'fastify';
import { WebSocketServer, type WebSocket } from 'ws';
import { WINTER_FESTIVAL_VENUE } from '@plexus/engine';
import type { ServerConfig } from './config.js';

export interface AppInstance {
  fastify: FastifyInstance;
  wss: WebSocketServer;
}

export function buildApp(config: ServerConfig): AppInstance {
  const fastify = Fastify({
    logger: {
      level: config.logLevel,
    },
  });

  fastify.addHook('onRequest', async (request, reply) => {
    reply.header('Access-Control-Allow-Origin', config.corsOrigin);
    reply.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    reply.header('Access-Control-Allow-Headers', 'Content-Type');
    if (request.method === 'OPTIONS') {
      return reply.code(204).send();
    }
  });

  fastify.get('/health', async () => {
    return {
      status: 'ok',
      service: 'plexus-server',
      venueId: WINTER_FESTIVAL_VENUE.id,
      timestamp: new Date().toISOString(),
    };
  });

  const wss = new WebSocketServer({
    server: fastify.server,
    path: config.wsPath,
  });

  wss.on('connection', (socket: WebSocket) => {
    socket.send(
      JSON.stringify({
        type: 'connected',
        service: 'plexus-ws',
        venueId: WINTER_FESTIVAL_VENUE.id,
        timestamp: new Date().toISOString(),
      }),
    );

    socket.on('message', (raw) => {
      const text = raw.toString();
      if (text === 'ping') {
        socket.send(
          JSON.stringify({
            type: 'pong',
            timestamp: new Date().toISOString(),
          }),
        );
        return;
      }

      try {
        const parsed = JSON.parse(text) as { type?: string };
        if (parsed.type === 'ping') {
          socket.send(
            JSON.stringify({
              type: 'pong',
              timestamp: new Date().toISOString(),
            }),
          );
        }
      } catch {
        socket.send(
          JSON.stringify({
            type: 'error',
            message: 'Unsupported message format',
          }),
        );
      }
    });
  });

  fastify.addHook('onClose', async () => {
    await new Promise<void>((resolve) => {
      for (const client of wss.clients) {
        client.terminate();
      }
      wss.close(() => resolve());
    });
  });

  return { fastify, wss };
}
