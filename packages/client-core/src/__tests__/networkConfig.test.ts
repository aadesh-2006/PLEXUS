import { describe, expect, it } from 'vitest';
import { resolveNetworkConfig } from '../config/networkConfig';

describe('resolveNetworkConfig', () => {
  it('uses desktop 127.0.0.1 defaults when not running on native', () => {
    const res = resolveNetworkConfig({ isNative: false });
    expect(res).toEqual({
      ok: true,
      apiBaseUrl: 'http://127.0.0.1:3001',
      wsUrl: 'ws://127.0.0.1:3001/ws',
    });
  });

  it('fails clearly on native when endpoints are missing or point to localhost', () => {
    const missing = resolveNetworkConfig({ isNative: true });
    expect(missing.ok).toBe(false);

    const localhost = resolveNetworkConfig({
      isNative: true,
      apiBaseUrl: 'http://127.0.0.1:3001',
      wsUrl: 'ws://localhost:3001/ws',
    });
    expect(localhost.ok).toBe(false);
  });

  it('accepts LAN IP HTTP/WS in native development mode', () => {
    const res = resolveNetworkConfig({
      isNative: true,
      isProduction: false,
      apiBaseUrl: 'http://192.168.1.42:3001/',
      wsUrl: 'ws://192.168.1.42:3001/ws',
    });
    expect(res).toEqual({
      ok: true,
      apiBaseUrl: 'http://192.168.1.42:3001',
      wsUrl: 'ws://192.168.1.42:3001/ws',
    });
  });

  it('enforces HTTPS/WSS for production native builds', () => {
    const insecure = resolveNetworkConfig({
      isNative: true,
      isProduction: true,
      apiBaseUrl: 'http://192.168.1.42:3001',
      wsUrl: 'ws://192.168.1.42:3001/ws',
    });
    expect(insecure.ok).toBe(false);

    const secure = resolveNetworkConfig({
      isNative: true,
      isProduction: true,
      apiBaseUrl: 'https://api.plexus.example.com',
      wsUrl: 'wss://api.plexus.example.com/ws',
    });
    expect(secure.ok).toBe(true);
  });
});
