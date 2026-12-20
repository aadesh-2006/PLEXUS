import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectedAttendeeLocation } from '@plexus/engine';

export type SharingStatus =
  | 'idle'
  | 'requesting'
  | 'sharing'
  | 'denied'
  | 'unavailable'
  | 'error';

export interface LiveLocationState {
  status: SharingStatus;
  attendeeId: string | null;
  selfLocation: ProjectedAttendeeLocation | null;
  errorMessage: string | null;
  lastUpdatedAt: string | null;
  startSharing: () => Promise<void>;
  stopSharing: () => Promise<void>;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://127.0.0.1:3001';
const MIN_SEND_INTERVAL_MS = 3000;

export interface GeolocationLike {
  watchPosition: (
    success: (pos: GeolocationPosition) => void,
    error?: (err: GeolocationPositionError) => void,
    options?: PositionOptions,
  ) => number;
  clearWatch: (watchId: number) => void;
}

export function mapGeolocationError(err: Pick<GeolocationPositionError, 'code' | 'message'>): {
  status: SharingStatus;
  message: string;
} {
  if (err.code === 1) {
    return {
      status: 'denied',
      message: 'Location permission was denied. Enable browser location access to share.',
    };
  }
  if (err.code === 2) {
    return {
      status: 'error',
      message: 'Location is currently unavailable from your device.',
    };
  }
  if (err.code === 3) {
    return {
      status: 'error',
      message: 'Location request timed out. Try again in an open area.',
    };
  }
  return {
    status: 'error',
    message: err.message || 'Unable to read device location.',
  };
}

export function useLiveLocationSharing(
  eventId: string,
  geolocationOverride?: GeolocationLike | null,
): LiveLocationState {
  const [status, setStatus] = useState<SharingStatus>('idle');
  const [attendeeId, setAttendeeId] = useState<string | null>(null);
  const [selfLocation, setSelfLocation] = useState<ProjectedAttendeeLocation | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const sessionTokenRef = useRef<string | null>(null);
  const lastSentAtRef = useRef<number>(0);

  const geo: GeolocationLike | null =
    geolocationOverride !== undefined
      ? geolocationOverride
      : typeof navigator !== 'undefined' && 'geolocation' in navigator
        ? navigator.geolocation
        : null;

  const clearWatcher = useCallback(() => {
    if (watchIdRef.current !== null && geo) {
      geo.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, [geo]);

  useEffect(() => {
    return () => {
      clearWatcher();
    };
  }, [clearWatcher]);

  const stopSharing = useCallback(async () => {
    clearWatcher();
    const token = sessionTokenRef.current;
    setSelfLocation(null);
    setStatus('idle');
    setErrorMessage(null);

    if (token) {
      try {
        await fetch(`${API_BASE}/api/locations/stop`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Best-effort cleanup; server TTL also expires stale live locations
      }
    }
  }, [clearWatcher]);

  const startSharing = useCallback(async () => {
    if (!geo) {
      setStatus('unavailable');
      setErrorMessage('Browser geolocation is not supported on this device.');
      return;
    }

    clearWatcher();
    setStatus('requesting');
    setErrorMessage(null);

    let token = sessionTokenRef.current;
    if (!token) {
      try {
        const joinRes = await fetch(`${API_BASE}/api/events/${eventId}/join`, {
          method: 'POST',
        });
        if (!joinRes.ok) {
          setStatus('error');
          setErrorMessage('Unable to join event session.');
          return;
        }
        const joinData = (await joinRes.json()) as {
          attendeeId: string;
          sessionToken: string;
        };
        token = joinData.sessionToken;
        sessionTokenRef.current = token;
        setAttendeeId(joinData.attendeeId);
      } catch {
        setStatus('error');
        setErrorMessage('Unable to reach server to join event.');
        return;
      }
    }

    lastSentAtRef.current = 0;

    watchIdRef.current = geo.watchPosition(
      async (pos) => {
        const now = Date.now();
        if (now - lastSentAtRef.current < MIN_SEND_INTERVAL_MS) {
          return;
        }
        lastSentAtRef.current = now;

        const payload = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: Math.max(1, pos.coords.accuracy || 15),
          timestamp: new Date(pos.timestamp || now).toISOString(),
          ...(pos.coords.heading !== null && !Number.isNaN(pos.coords.heading)
            ? { heading: pos.coords.heading }
            : {}),
          ...(pos.coords.speed !== null && !Number.isNaN(pos.coords.speed)
            ? { speedMps: pos.coords.speed }
            : {}),
        };

        try {
          const res = await fetch(`${API_BASE}/api/locations/live`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(payload),
          });
          const body = (await res.json()) as {
            location?: ProjectedAttendeeLocation;
            error?: string;
          };

          if (!res.ok) {
            setStatus('error');
            setErrorMessage(body.error ?? 'Location update rejected.');
            return;
          }

          if (body.location) {
            setSelfLocation(body.location);
            setLastUpdatedAt(body.location.timestamp);
            setStatus('sharing');
            setErrorMessage(null);
          }
        } catch {
          setStatus('error');
          setErrorMessage('Failed to send location update to server.');
        }
      },
      (err) => {
        const mapped = mapGeolocationError(err);
        setStatus(mapped.status);
        setErrorMessage(mapped.message);
        if (mapped.status === 'denied') {
          clearWatcher();
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 10000,
      },
    );
  }, [clearWatcher, eventId, geo]);

  return {
    status,
    attendeeId,
    selfLocation,
    errorMessage,
    lastUpdatedAt,
    startSharing,
    stopSharing,
  };
}
