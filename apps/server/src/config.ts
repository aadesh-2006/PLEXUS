export interface ServerConfig {
  port: number;
  host: string;
  logLevel: string;
  corsOrigin: string;
  wsPath: string;
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsedPort = Number.parseInt(env.PORT ?? '3001', 10);

  return {
    port: Number.isNaN(parsedPort) ? 3001 : parsedPort,
    host: env.HOST ?? '127.0.0.1',
    logLevel: env.LOG_LEVEL ?? 'info',
    corsOrigin: env.CORS_ORIGIN ?? 'http://localhost:5173',
    wsPath: env.WS_PATH ?? '/ws',
  };
}
