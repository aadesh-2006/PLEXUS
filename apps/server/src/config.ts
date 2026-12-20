export interface ServerConfig {
  port: number;
  host: string;
  logLevel: string;
  corsOrigin: string;
  wsPath: string;
  tickIntervalMs: number;
  initialPopulation: number;
  autoStartSimulation: boolean;
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsedPort = Number.parseInt(env.PORT ?? '3001', 10);
  const parsedTick = Number.parseInt(env.SIM_TICK_MS ?? '500', 10);
  const parsedPop = Number.parseInt(env.SIM_POPULATION ?? '350', 10);

  return {
    port: Number.isNaN(parsedPort) ? 3001 : parsedPort,
    host: env.HOST ?? (env.RENDER ? '0.0.0.0' : '127.0.0.1'),
    logLevel: env.LOG_LEVEL ?? 'info',
    corsOrigin:
      env.CORS_ORIGIN ??
      'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174',
    wsPath: env.WS_PATH ?? '/ws',
    tickIntervalMs: Number.isNaN(parsedTick) ? 500 : Math.max(100, parsedTick),
    initialPopulation: Number.isNaN(parsedPop) ? 350 : parsedPop,
    autoStartSimulation: env.SIM_AUTO_START !== 'false',
  };
}
