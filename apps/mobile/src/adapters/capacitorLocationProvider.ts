import type {
  LocationProvider,
  LocationProviderError,
  LocationSample,
} from '@plexus/client-core';
import { Geolocation, type Position } from '@capacitor/geolocation';

export interface CapacitorPermissionStatus {
  location: string;
  coarseLocation: string;
}

export interface CapacitorGeolocationPlugin {
  checkPermissions: () => Promise<CapacitorPermissionStatus>;
  requestPermissions: (options?: {
    permissions: Array<'location' | 'coarseLocation'>;
  }) => Promise<CapacitorPermissionStatus>;
  watchPosition: (
    options: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number },
    callback: (position: Position | null, err?: unknown) => void,
  ) => Promise<string>;
  clearWatch: (options: { id: string }) => Promise<void>;
}

export function mapCapacitorLocationError(err: unknown): LocationProviderError {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err ?? 'Location error');

  const lower = message.toLowerCase();

  if (lower.includes('denied') || lower.includes('permission')) {
    return {
      code: 'permission_denied',
      message: 'Location permission was denied. Enable location access in Android settings.',
    };
  }
  if (lower.includes('timeout')) {
    return {
      code: 'timeout',
      message: 'GPS request timed out. Try moving to a clearer sky view.',
    };
  }
  if (lower.includes('disabled') || lower.includes('unavailable') || lower.includes('provider')) {
    return {
      code: 'position_unavailable',
      message: 'Device GPS/location services are currently unavailable.',
    };
  }

  return {
    code: 'unknown',
    message: message || 'Unable to read native device location.',
  };
}

function isPermissionGranted(status: CapacitorPermissionStatus): boolean {
  return status.location === 'granted' || status.coarseLocation === 'granted';
}

export function createCapacitorLocationProvider(
  plugin: CapacitorGeolocationPlugin = Geolocation,
): LocationProvider {
  return {
    isAvailable: () => Boolean(plugin),

    ensurePermission: async () => {
      const current = await plugin.checkPermissions();
      if (isPermissionGranted(current)) {
        return 'granted';
      }
      const requested = await plugin.requestPermissions({
        permissions: ['location', 'coarseLocation'],
      });
      return isPermissionGranted(requested) ? 'granted' : 'denied';
    },

    startWatch: async (
      onLocation: (sample: LocationSample) => void,
      onError: (error: LocationProviderError) => void,
    ) => {
      let cancelled = false;
      let watchId: string | null = null;

      const registrationPromise = plugin.watchPosition(
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 5000,
        },
        (position, err) => {
          if (cancelled) return;

          if (err) {
            onError(mapCapacitorLocationError(err));
            return;
          }

          if (!position) return;

          onLocation({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracyMeters: Math.max(1, position.coords.accuracy || 15),
            timestampMs: position.timestamp || Date.now(),
            ...(position.coords.heading !== null &&
            position.coords.heading !== undefined &&
            !Number.isNaN(position.coords.heading)
              ? { heading: position.coords.heading }
              : {}),
            ...(position.coords.speed !== null &&
            position.coords.speed !== undefined &&
            !Number.isNaN(position.coords.speed)
              ? { speedMps: position.coords.speed }
              : {}),
          });
        },
      );

      watchId = await registrationPromise;

      // If stop() was called while watchPosition() was still registering,
      // clear the native watcher immediately.
      if (cancelled) {
        const idToClear = watchId;
        watchId = null;
        await plugin.clearWatch({ id: idToClear });
      }

      return {
        stop: async () => {
          cancelled = true;
          if (watchId !== null) {
            const idToClear = watchId;
            watchId = null;
            await plugin.clearWatch({ id: idToClear });
          }
        },
      };
    },
  };
}
