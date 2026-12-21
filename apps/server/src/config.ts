export interface ServerConfig {
  port: number;
  host: string;
  logLevel: string;
  corsOrigin: string;
  wsPath: string;
  tickIntervalMs: number;
  initialPopulation: number;
  autoStartSimulation: boolean;
  organizerAccessKey?: string;
  organizerSessionTtlMs: number;
  attendeeSessionTtlMs: number;
  loginRateLimitMax: number;
  joinRateLimitMax: number;
  trustProxyHops: number;
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsedPort = Number.parseInt(env.PORT ?? '3001', 10);
  const parsedTick = Number.parseInt(env.SIM_TICK_MS ?? '500', 10);
  const parsedPop = Number.parseInt(env.SIM_POPULATION ?? '350', 10);
  const parsedOrgTtl = Number.parseInt(env.ORGANIZER_SESSION_TTL_MS ?? '3600000', 10);
  const parsedAttTtl = Number.parseInt(env.ATTENDEE_SESSION_TTL_MS ?? '14400000', 10);
  const parsedLoginMax = Number.parseInt(env.LOGIN_RATE_LIMIT_MAX ?? '10', 10);
  const parsedJoinMax = Number.parseInt(env.JOIN_RATE_LIMIT_MAX ?? '30', 10);
  const parsedTrustProxy = Number.parseInt(
    env.TRUST_PROXY_HOPS ?? (env.RENDER ? '1' : '0'),
    10,
  );
  const rawAccessKey = env.ORGANIZER_ACCESS_KEY?.trim();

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
    ...(rawAccessKey ? { organizerAccessKey: rawAccessKey } : {}),
    organizerSessionTtlMs: Number.isNaN(parsedOrgTtl) ? 3_600_000 : Math.max(1000, parsedOrgTtl),
    attendeeSessionTtlMs: Number.isNaN(parsedAttTtl) ? 14_400_000 : Math.max(1000, parsedAttTtl),
    loginRateLimitMax: Number.isNaN(parsedLoginMax) ? 10 : Math.max(1, parsedLoginMax),
    joinRateLimitMax: Number.isNaN(parsedJoinMax) ? 30 : Math.max(1, parsedJoinMax),
    trustProxyHops: Number.isNaN(parsedTrustProxy) ? 0 : Math.max(0, parsedTrustProxy),
  };
}
