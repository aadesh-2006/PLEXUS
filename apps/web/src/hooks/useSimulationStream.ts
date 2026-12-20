import { useCallback, useEffect, useRef, useState } from 'react';
import type { OperatingMode, SimulationSnapshot } from '@plexus/engine';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export interface SimulationStreamState {
  connectionStatus: ConnectionStatus;
  mode: OperatingMode;
  running: boolean;
  population: number;
  snapshot: SimulationSnapshot | null;
  error: string | null;
  setMode: (mode: OperatingMode) => Promise<void>;
  sendControl: (action: 'start' | 'pause' | 'reset') => Promise<void>;
  updatePopulation: (population: number) => Promise<void>;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://127.0.0.1:3001';
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://127.0.0.1:3001/ws';

interface SnapshotEnvelope {
  type: 'snapshot';
  mode?: OperatingMode;
  running: boolean;
  population: number;
  snapshot: SimulationSnapshot;
}

export function useSimulationStream(): SimulationStreamState {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [mode, setModeState] = useState<OperatingMode>('simulation');
  const [running, setRunning] = useState(false);
  const [population, setPopulation] = useState(350);
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;

    const connect = () => {
      if (unmountedRef.current) return;
      setConnectionStatus(attemptRef.current === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current) {
          ws.close();
          return;
        }
        attemptRef.current = 0;
        setConnectionStatus('connected');
        setError(null);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data)) as
            | SnapshotEnvelope
            | { type: 'error'; message: string };
          if (data.type === 'snapshot') {
            if (data.mode) setModeState(data.mode);
            setRunning(data.running);
            setPopulation(data.population);
            setSnapshot(data.snapshot);
          } else if (data.type === 'error') {
            setError(data.message);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onerror = () => {
        setError('WebSocket connection error. Retrying...');
      };

      ws.onclose = () => {
        wsRef.current = null;
        if (unmountedRef.current) return;
        setConnectionStatus('reconnecting');
        const delayMs = Math.min(8000, 1000 * 2 ** attemptRef.current);
        attemptRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      unmountedRef.current = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  const postAction = useCallback(async (path: string, body?: object) => {
    try {
      const response = await fetch(`${API_BASE}${path}`, {
        method: 'POST',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });

      const payload = (await response.json()) as {
        mode?: OperatingMode;
        running?: boolean;
        population?: number;
        snapshot?: SimulationSnapshot;
        error?: string;
      };

      if (!response.ok) {
        setError(payload.error ?? 'Request failed.');
        return;
      }

      if (payload.mode) setModeState(payload.mode);
      if (payload.snapshot) {
        setRunning(Boolean(payload.running));
        if (typeof payload.population === 'number') {
          setPopulation(payload.population);
        }
        setSnapshot(payload.snapshot);
      }
      setError(null);
    } catch {
      setError('Unable to reach PLEXUS server.');
    }
  }, []);

  const setMode = useCallback(
    async (nextMode: OperatingMode) => {
      await postAction('/api/mode', { mode: nextMode });
    },
    [postAction],
  );

  const sendControl = useCallback(
    async (action: 'start' | 'pause' | 'reset') => {
      await postAction(`/api/simulation/${action}`);
    },
    [postAction],
  );

  const updatePopulation = useCallback(
    async (nextPopulation: number) => {
      await postAction('/api/simulation/population', { population: nextPopulation });
    },
    [postAction],
  );

  return {
    connectionStatus,
    mode,
    running,
    population,
    snapshot,
    error,
    setMode,
    sendControl,
    updatePopulation,
  };
}
