import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectedAttendeeLocation } from '@plexus/engine';
import {
  LocationSharingController,
  mapGeolocationError,
  type GeolocationLike,
  type LocationSharingSnapshot,
  type SharingStatus,
} from './locationSharingController.js';
import type { LocationProvider } from '../location/locationProvider.js';

export { mapGeolocationError, type GeolocationLike, type SharingStatus };

export interface LiveLocationOptions {
  apiBaseUrl?: string;
  locationProvider?: LocationProvider;
  /** @deprecated Prefer locationProvider. */
  geolocationOverride?: GeolocationLike | null;
}

export interface LiveLocationState {
  status: SharingStatus;
  attendeeId: string | null;
  selfLocation: ProjectedAttendeeLocation | null;
  errorMessage: string | null;
  lastUpdatedAt: string | null;
  startSharing: () => Promise<void>;
  stopSharing: () => Promise<void>;
}

const DEFAULT_BROWSER_API =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://127.0.0.1:3001';

export function useLiveLocationSharing(
  eventId: string,
  options: LiveLocationOptions = {},
): LiveLocationState {
  const [snapshot, setSnapshot] = useState<LocationSharingSnapshot>({
    status: 'idle',
    attendeeId: null,
    selfLocation: null,
    errorMessage: null,
    lastUpdatedAt: null,
  });

  const controllerRef = useRef<LocationSharingController | null>(null);

  if (!controllerRef.current || controllerRef.current.isDisposed()) {
    controllerRef.current = new LocationSharingController({
      eventId,
      apiBase: options.apiBaseUrl ?? DEFAULT_BROWSER_API,
      locationProvider: options.locationProvider,
      geolocation: options.geolocationOverride,
      onChange: setSnapshot,
    });
  }

  useEffect(() => {
    const controller = controllerRef.current;
    return () => {
      controller?.dispose();
    };
  }, []);

  const startSharing = useCallback(async () => {
    await controllerRef.current?.startSharing();
  }, []);

  const stopSharing = useCallback(async () => {
    await controllerRef.current?.stopSharing();
  }, []);

  return {
    ...snapshot,
    startSharing,
    stopSharing,
  };
}
