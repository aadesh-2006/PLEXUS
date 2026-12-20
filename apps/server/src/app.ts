import Fastify, { type FastifyInstance } from 'fastify';
import { WebSocket, WebSocketServer } from 'ws';
import { WINTER_FESTIVAL_VENUE, type OperatingMode } from '@plexus/engine';
import type { ServerConfig } from './config.js';
import { LocationIngestionService } from './locationIngestionService.js';
import { SessionService } from './sessionService.js';
import {
  isValidPopulation,
  MAX_SIMULATION_POPULATION,
  MIN_SIMULATION_POPULATION,
  SimulationService,
} from './simulationService.js';

export interface AppInstance {
  fastify: FastifyInstance;
  wss: WebSocketServer;
  simulationService: SimulationService;
  ingestionService: LocationIngestionService;
  sessionService: SessionService;
}

type IncomingWsMessage =
  | { type: 'ping' }
  | { type: 'control'; action: 'start' | 'pause' | 'reset'; population?: number }
  | { type: 'set_population'; population: number }
  | { type: 'set_mode'; mode: OperatingMode };

export function buildApp(config: ServerConfig): AppInstance {
  const fastify = Fastify({
    logger: {
      level: config.logLevel,
    },
  });

  const sessionService = new SessionService(WINTER_FESTIVAL_VENUE.id);
  const ingestionService = new LocationIngestionService(WINTER_FESTIVAL_VENUE);
  const simulationService = new SimulationService(ingestionService, {
    tickIntervalMs: config.tickIntervalMs,
    initialPopulation: config.initialPopulation,
    autoStart: config.autoStartSimulation,
  });

  const pruneTimer = setInterval(() => {
    const removed = ingestionService.pruneStaleLive(60_000);
    if (removed > 0) {
      simulationService.broadcastLiveUpdate();
    }
  }, 15_000);

  const allowedOrigins = config.corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  fastify.addHook('onRequest', async (request, reply) => {
    const reqOrigin = request.headers.origin;
    const allowOrigin =
      reqOrigin && allowedOrigins.includes(reqOrigin)
        ? reqOrigin
        : (allowedOrigins[0] ?? '*');
    reply.header('Access-Control-Allow-Origin', allowOrigin);
    reply.header('Vary', 'Origin');
    reply.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    reply.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (request.method === 'OPTIONS') {
      return reply.code(204).send();
    }
  });

  fastify.get('/health', async () => {
    const state = simulationService.getState();
    return {
      status: 'ok',
      service: 'plexus-server',
      venueId: WINTER_FESTIVAL_VENUE.id,
      mode: state.mode,
      running: state.running,
      tick: state.snapshot.tick,
      liveCount: ingestionService.getLiveCount(),
      simulationCount: ingestionService.getSimulationCount(),
      timestamp: new Date().toISOString(),
    };
  });

  fastify.get('/api/simulation', async () => {
    return simulationService.getState();
  });

  fastify.post<{ Body?: { mode?: unknown } }>('/api/mode', async (request, reply) => {
    const mode = request.body?.mode;
    if (mode !== 'live' && mode !== 'simulation') {
      return reply.code(400).send({ error: 'mode must be "live" or "simulation".' });
    }
    return simulationService.setMode(mode);
  });

  fastify.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/join',
    async (request, reply) => {
      const session = sessionService.joinEvent(request.params.eventId);
      if (!session) {
        return reply.code(404).send({ error: 'Event not found.' });
      }
      return {
        eventId: session.eventId,
        attendeeId: session.attendeeId,
        sessionToken: session.sessionToken,
        disclaimer: 'Anonymous demo session token — not production authentication.',
      };
    },
  );

  fastify.post('/api/locations/live', async (request, reply) => {
    const session = sessionService.resolveSession(request.headers.authorization);
    if (!session) {
      return reply.code(401).send({ error: 'Valid event session token is required.' });
    }

    const result = ingestionService.ingestLiveUpdate(session, request.body);
    if (!result.ok) {
      return reply.code(400).send({ error: result.errors.join(' ') });
    }

    simulationService.broadcastLiveUpdate();
    return {
      accepted: true,
      mode: simulationService.getMode(),
      location: result.location,
    };
  });

  fastify.post('/api/locations/stop', async (request, reply) => {
    const session = sessionService.resolveSession(request.headers.authorization);
    if (!session) {
      return reply.code(401).send({ error: 'Valid event session token is required.' });
    }

    const removed = ingestionService.stopLiveSharing(session.attendeeId);
    const sessionRevoked = sessionService.revokeSession(request.headers.authorization);
    simulationService.broadcastLiveUpdate();
    return {
      stopped: true,
      removed,
      sessionRevoked,
    };
  });

  fastify.get<{ Params: { attendeeId: string } }>(
    '/api/attendees/:attendeeId/location',
    async (request, reply) => {
      const session = sessionService.resolveSession(request.headers.authorization);
      if (!session) {
        return reply.code(401).send({ error: 'Authentication required.' });
      }
      if (session.attendeeId !== request.params.attendeeId) {
        return reply.code(403).send({
          error: 'Forbidden: cannot access another attendee location.',
        });
      }
      const location = ingestionService.getAttendeeSelfLocation(session.attendeeId);
      return {
        attendeeId: session.attendeeId,
        location,
      };
    },
  );

  fastify.post('/api/simulation/start', async () => {
    return simulationService.start();
  });

  fastify.post('/api/simulation/pause', async () => {
    return simulationService.pause();
  });

  fastify.post<{ Body?: { population?: unknown } }>(
    '/api/simulation/reset',
    async (request, reply) => {
      const pop = request.body?.population;
      if (pop !== undefined && !isValidPopulation(pop)) {
        return reply.code(400).send({
          error: `Population must be between ${MIN_SIMULATION_POPULATION} and ${MAX_SIMULATION_POPULATION}.`,
        });
      }
      return simulationService.reset(pop);
    },
  );

  fastify.post<{ Body?: { population?: unknown } }>(
    '/api/simulation/population',
    async (request, reply) => {
      const pop = request.body?.population;
      if (!isValidPopulation(pop)) {
        return reply.code(400).send({
          error: `Population must be a number between ${MIN_SIMULATION_POPULATION} and ${MAX_SIMULATION_POPULATION}.`,
        });
      }
      return simulationService.setPopulation(pop);
    },
  );

  const wss = new WebSocketServer({
    server: fastify.server,
    path: config.wsPath,
  });

  const unsubscribe = simulationService.subscribe((payload) => {
    const message = JSON.stringify({
      type: 'snapshot',
      ...payload,
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  });

  wss.on('connection', (socket: WebSocket) => {
    const initialState = simulationService.getState();
    socket.send(
      JSON.stringify({
        type: 'snapshot',
        ...initialState,
      }),
    );

    socket.on('message', (raw) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        socket.send(JSON.stringify({ type: 'error', message: 'Invalid JSON payload.' }));
        return;
      }

      if (!isValidWsMessage(parsed)) {
        socket.send(JSON.stringify({ type: 'error', message: 'Invalid control message.' }));
        return;
      }

      if (parsed.type === 'ping') {
        socket.send(
          JSON.stringify({
            type: 'pong',
            timestamp: new Date().toISOString(),
          }),
        );
        return;
      }

      if (parsed.type === 'set_mode') {
        simulationService.setMode(parsed.mode);
        return;
      }

      if (parsed.type === 'control') {
        if (parsed.action === 'start') {
          simulationService.start();
        } else if (parsed.action === 'pause') {
          simulationService.pause();
        } else if (parsed.action === 'reset') {
          if (parsed.population !== undefined && !isValidPopulation(parsed.population)) {
            socket.send(
              JSON.stringify({
                type: 'error',
                message: `Population must be between ${MIN_SIMULATION_POPULATION} and ${MAX_SIMULATION_POPULATION}.`,
              }),
            );
            return;
          }
          simulationService.reset(parsed.population);
        }
        return;
      }

      if (parsed.type === 'set_population') {
        if (!isValidPopulation(parsed.population)) {
          socket.send(
            JSON.stringify({
              type: 'error',
              message: `Population must be between ${MIN_SIMULATION_POPULATION} and ${MAX_SIMULATION_POPULATION}.`,
            }),
          );
          return;
        }
        simulationService.setPopulation(parsed.population);
      }
    });
  });

  fastify.addHook('onClose', async () => {
    clearInterval(pruneTimer);
    unsubscribe();
    simulationService.dispose();
    await new Promise<void>((resolve) => {
      for (const client of wss.clients) {
        client.terminate();
      }
      wss.close(() => resolve());
    });
  });

  return { fastify, wss, simulationService, ingestionService, sessionService };
}

function isValidWsMessage(msg: unknown): msg is IncomingWsMessage {
  if (!msg || typeof msg !== 'object') return false;
  const record = msg as Record<string, unknown>;
  if (record.type === 'ping') return true;
  if (record.type === 'set_population') return typeof record.population === 'number';
  if (record.type === 'set_mode') {
    return record.mode === 'live' || record.mode === 'simulation';
  }
  if (record.type === 'control') {
    return (
      record.action === 'start' ||
      record.action === 'pause' ||
      record.action === 'reset'
    );
  }
  return false;
}
