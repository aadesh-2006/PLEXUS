export interface LocationSample {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  timestampMs: number;
  heading?: number;
  speedMps?: number;
}

export type LocationProviderErrorCode =
  | 'permission_denied'
  | 'position_unavailable'
  | 'timeout'
  | 'unavailable'
  | 'unknown';

export interface LocationProviderError {
  code: LocationProviderErrorCode;
  message: string;
}

export interface LocationWatchHandle {
  stop: () => Promise<void>;
}

export interface LocationProvider {
  isAvailable: () => boolean | Promise<boolean>;
  ensurePermission?: () => Promise<'granted' | 'denied'>;
  startWatch: (
    onLocation: (sample: LocationSample) => void,
    onError: (error: LocationProviderError) => void,
  ) => Promise<LocationWatchHandle>;
}

export interface GeolocationLike {
  watchPosition: (
    success: (pos: GeolocationPosition) => void,
    error?: (err: GeolocationPositionError) => void,
    options?: PositionOptions,
  ) => number;
  clearWatch: (watchId: number) => void;
}

export function mapBrowserGeolocationError(
  err: Pick<GeolocationPositionError, 'code' | 'message'>,
): LocationProviderError {
  if (err.code === 1) {
    return {
      code: 'permission_denied',
      message: 'Location permission was denied. Enable location access to share.',
    };
  }
  if (err.code === 2) {
    return {
      code: 'position_unavailable',
      message: 'Location is currently unavailable from your device.',
    };
  }
  if (err.code === 3) {
    return {
      code: 'timeout',
      message: 'Location request timed out. Try again in an open area.',
    };
  }
  return {
    code: 'unknown',
    message: err.message || 'Unable to read device location.',
  };
}

export function createBrowserLocationProvider(
  geoOverride?: GeolocationLike | null,
): LocationProvider {
  const geo: GeolocationLike | null =
    geoOverride !== undefined
      ? geoOverride
      : typeof navigator !== 'undefined' && 'geolocation' in navigator
        ? navigator.geolocation
        : null;

  return {
    isAvailable: () => geo !== null,
    startWatch: async (onLocation, onError) => {
      if (!geo) {
        throw new Error('Browser geolocation is not available.');
      }

      const watchId = geo.watchPosition(
        (pos) => {
          onLocation({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: Math.max(1, pos.coords.accuracy || 15),
            timestampMs: pos.timestamp || Date.now(),
            ...(pos.coords.heading !== null && !Number.isNaN(pos.coords.heading)
              ? { heading: pos.coords.heading }
              : {}),
            ...(pos.coords.speed !== null && !Number.isNaN(pos.coords.speed)
              ? { speedMps: pos.coords.speed }
              : {}),
          });
        },
        (err) => {
          onError(mapBrowserGeolocationError(err));
        },
        {
          enableHighAccuracy: true,
          maximumAge: 5000,
          timeout: 10000,
        },
      );

      return {
        stop: async () => {
          geo.clearWatch(watchId);
        },
      };
    },
  };
}
