export interface NetworkConfigInput {
  isNative: boolean;
  isProduction?: boolean;
  apiBaseUrl?: string;
  wsUrl?: string;
}

export type NetworkConfigResult =
  | { ok: true; apiBaseUrl: string; wsUrl: string }
  | { ok: false; error: string };

const DESKTOP_DEFAULT_API = 'http://127.0.0.1:3001';
const DESKTOP_DEFAULT_WS = 'ws://127.0.0.1:3001/ws';

function isLocalhostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

export function resolveNetworkConfig(input: NetworkConfigInput): NetworkConfigResult {
  const api = input.apiBaseUrl?.trim() ?? '';
  const ws = input.wsUrl?.trim() ?? '';

  if (!input.isNative) {
    return {
      ok: true,
      apiBaseUrl: api || DESKTOP_DEFAULT_API,
      wsUrl: ws || DESKTOP_DEFAULT_WS,
    };
  }

  if (!api || !ws) {
    return {
      ok: false,
      error:
        'Native mobile requires VITE_API_BASE_URL and VITE_WS_URL to be configured (e.g. your laptop LAN IP for dev, or HTTPS/WSS for production).',
    };
  }

  if (isLocalhostUrl(api) || isLocalhostUrl(ws)) {
    return {
      ok: false,
      error:
        'Native mobile cannot connect to localhost or 127.0.0.1. Configure VITE_API_BASE_URL and VITE_WS_URL with your laptop LAN IP or HTTPS/WSS endpoint.',
    };
  }

  let parsedApi: URL;
  let parsedWs: URL;
  try {
    parsedApi = new URL(api);
    parsedWs = new URL(ws);
  } catch {
    return {
      ok: false,
      error: 'Invalid VITE_API_BASE_URL or VITE_WS_URL format.',
    };
  }

  if (input.isProduction) {
    if (parsedApi.protocol !== 'https:' || parsedWs.protocol !== 'wss:') {
      return {
        ok: false,
        error: 'Production native builds must use HTTPS and WSS endpoints.',
      };
    }
  }

  return {
    ok: true,
    apiBaseUrl: api.replace(/\/+$/, ''),
    wsUrl: ws,
  };
}
