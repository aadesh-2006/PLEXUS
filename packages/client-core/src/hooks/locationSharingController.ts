import type { ProjectedAttendeeLocation } from '@plexus/engine';
import {
  createBrowserLocationProvider,
  mapBrowserGeolocationError,
  type GeolocationLike,
  type LocationProvider,
  type LocationProviderError,
  type LocationSample,
  type LocationWatchHandle,
} from '../location/locationProvider.js';

export type SharingStatus =
  | 'idle'
  | 'requesting'
  | 'sharing'
  | 'denied'
  | 'unavailable'
  | 'error';

export type { GeolocationLike };

export interface LocationSharingSnapshot {
  status: SharingStatus;
  attendeeId: string | null;
  selfLocation: ProjectedAttendeeLocation | null;
  errorMessage: string | null;
  lastUpdatedAt: string | null;
}

export interface CleanupErrorInfo {
  status?: number;
  message: string;
}

export interface ControllerDeps {
  eventId: string;
  apiBase: string;
  locationProvider?: LocationProvider;
  /** @deprecated Prefer locationProvider; retained for browser compatibility. */
  geolocation?: GeolocationLike | null;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  minSendIntervalMs?: number;
  onChange: (snapshot: LocationSharingSnapshot) => void;
  onCleanupError?: (info: CleanupErrorInfo) => void;
}

export function mapGeolocationError(err: Pick<GeolocationPositionError, 'code' | 'message'>): {
  status: SharingStatus;
  message: string;
} {
  const mapped = mapBrowserGeolocationError(err);
  return {
    status: mapped.code === 'permission_denied' ? 'denied' : 'error',
    message: mapped.message,
  };
}

export class LocationSharingController {
  private readonly eventId: string;
  private readonly apiBase: string;
  private readonly provider: LocationProvider;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;
  private readonly minSendIntervalMs: number;
  private readonly onChange: (snapshot: LocationSharingSnapshot) => void;
  private readonly onCleanupError?: (info: CleanupErrorInfo) => void;

  private watchHandle: LocationWatchHandle | null = null;
  private sessionToken: string | null = null;
  private lastSentAt = 0;
  private generation = 0;
  private active = false;
  private disposed = false;
  private lastCleanupError: string | null = null;

  private state: LocationSharingSnapshot = {
    status: 'idle',
    attendeeId: null,
    selfLocation: null,
    errorMessage: null,
    lastUpdatedAt: null,
  };

  constructor(deps: ControllerDeps) {
    this.eventId = deps.eventId;
    this.apiBase = deps.apiBase;
    this.provider =
      deps.locationProvider ?? createBrowserLocationProvider(deps.geolocation);
    this.fetchFn = deps.fetchFn ?? fetch;
    this.nowFn = deps.nowFn ?? (() => Date.now());
    this.minSendIntervalMs = deps.minSendIntervalMs ?? 3000;
    this.onChange = deps.onChange;
    this.onCleanupError = deps.onCleanupError;
  }

  public getState(): LocationSharingSnapshot {
    return { ...this.state };
  }

  public getSessionToken(): string | null {
    return this.sessionToken;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public getLastCleanupError(): string | null {
    return this.lastCleanupError;
  }

  private emit(patch: Partial<LocationSharingSnapshot>): void {
    this.state = { ...this.state, ...patch };
    if (this.disposed) return;
    this.onChange(this.getState());
  }

  private async stopWatchHandle(): Promise<void> {
    if (this.watchHandle) {
      const handle = this.watchHandle;
      this.watchHandle = null;
      try {
        await handle.stop();
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  private async revokeToken(token: string | null): Promise<boolean> {
    if (!token) return true;
    try {
      const response = await this.fetchFn(`${this.apiBase}/api/locations/stop`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const message = `Session revocation failed with HTTP ${response.status}.`;
        this.lastCleanupError = message;
        this.onCleanupError?.({ status: response.status, message });
        return false;
      }
      this.lastCleanupError = null;
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Network error during session revocation.';
      this.lastCleanupError = message;
      this.onCleanupError?.({ message });
      return false;
    }
  }

  public async stopSharing(): Promise<void> {
    this.generation += 1;
    this.active = false;

    const tokenToRevoke = this.sessionToken;
    this.sessionToken = null;
    this.emit({
      status: 'idle',
      attendeeId: null,
      selfLocation: null,
      errorMessage: null,
      lastUpdatedAt: null,
    });

    await this.stopWatchHandle();
    await this.revokeToken(tokenToRevoke);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation += 1;
    this.active = false;

    const tokenToRevoke = this.sessionToken;
    this.sessionToken = null;
    this.state = {
      ...this.state,
      status: 'idle',
      attendeeId: null,
      selfLocation: null,
      lastUpdatedAt: null,
    };

    void this.stopWatchHandle();
    void this.revokeToken(tokenToRevoke);
  }

  public async startSharing(): Promise<void> {
    if (this.disposed) return;
    if (!this.apiBase) {
      this.emit({
        status: 'error',
        errorMessage: 'API endpoint is not configured for location sharing.',
      });
      return;
    }

    this.generation += 1;
    const myGeneration = this.generation;
    this.active = true;

    const priorToken = this.sessionToken;
    this.sessionToken = null;

    this.emit({
      status: 'requesting',
      attendeeId: null,
      selfLocation: null,
      errorMessage: null,
      lastUpdatedAt: null,
    });

    if (this.watchHandle) {
      await this.stopWatchHandle();
      if (!this.active || this.generation !== myGeneration) {
        if (priorToken) await this.revokeToken(priorToken);
        return;
      }
    }

    if (priorToken) {
      void this.revokeToken(priorToken);
    }

    const availResult = this.provider.isAvailable();
    const available = typeof availResult === 'boolean' ? availResult : await availResult;
    if (!this.active || this.generation !== myGeneration) return;
    if (!available) {
      this.active = false;
      this.emit({
        status: 'unavailable',
        errorMessage: 'Location services are not available on this device.',
      });
      return;
    }

    if (this.provider.ensurePermission) {
      try {
        const perm = await this.provider.ensurePermission();
        if (!this.active || this.generation !== myGeneration) return;
        if (perm === 'denied') {
          this.active = false;
          this.emit({
            status: 'denied',
            attendeeId: null,
            selfLocation: null,
            lastUpdatedAt: null,
            errorMessage: 'Location permission was denied. Enable location access to share.',
          });
          return;
        }
      } catch {
        if (!this.active || this.generation !== myGeneration) return;
        this.active = false;
        this.emit({
          status: 'error',
          errorMessage: 'Unable to verify location permission.',
        });
        return;
      }
    }

    let token: string;
    try {
      const joinRes = await this.fetchFn(`${this.apiBase}/api/events/${this.eventId}/join`, {
        method: 'POST',
      });
      if (!joinRes.ok) {
        if (!this.active || this.generation !== myGeneration) return;
        this.active = false;
        this.emit({
          status: 'error',
          errorMessage: 'Unable to join event session.',
        });
        return;
      }

      const joinData = (await joinRes.json()) as {
        attendeeId: string;
        sessionToken: string;
      };

      // If user stopped sharing or started a newer session while /join was in flight,
      // revoke only this orphaned token without touching any newer session.
      if (!this.active || this.generation !== myGeneration) {
        await this.revokeToken(joinData.sessionToken);
        return;
      }

      token = joinData.sessionToken;
      this.sessionToken = token;
      this.emit({ attendeeId: joinData.attendeeId });
    } catch {
      if (!this.active || this.generation !== myGeneration) return;
      this.active = false;
      this.emit({
        status: 'error',
        errorMessage: 'Unable to reach server to join event.',
      });
      return;
    }

    this.lastSentAt = 0;

    try {
      const handle = await this.provider.startWatch(
        (sample) => {
          void this.handleSample(sample, token, myGeneration);
        },
        (err) => {
          void this.handleProviderError(err, token, myGeneration);
        },
      );

      // Critical async guard: if stopSharing() or a new startSharing() happened
      // while startWatch() was awaiting native plugin registration, stop immediately.
      if (!this.active || this.generation !== myGeneration) {
        await handle.stop();
        return;
      }

      this.watchHandle = handle;
    } catch (err) {
      if (!this.active || this.generation !== myGeneration) return;
      this.active = false;
      this.sessionToken = null;
      this.emit({
        status: 'error',
        attendeeId: null,
        errorMessage: err instanceof Error ? err.message : 'Failed to start location watcher.',
      });
      await this.revokeToken(token);
    }
  }

  private async handleSample(
    sample: LocationSample,
    token: string,
    myGeneration: number,
  ): Promise<void> {
    if (!this.active || this.generation !== myGeneration) {
      return;
    }

    const now = this.nowFn();
    if (this.lastSentAt !== 0 && now - this.lastSentAt < this.minSendIntervalMs) {
      return;
    }
    this.lastSentAt = now;

    const payload = {
      latitude: sample.latitude,
      longitude: sample.longitude,
      accuracyMeters: Math.max(1, sample.accuracyMeters || 15),
      timestamp: new Date(sample.timestampMs || now).toISOString(),
      ...(sample.heading !== undefined ? { heading: sample.heading } : {}),
      ...(sample.speedMps !== undefined ? { speedMps: sample.speedMps } : {}),
    };

    try {
      const res = await this.fetchFn(`${this.apiBase}/api/locations/live`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (!this.active || this.generation !== myGeneration) {
        return;
      }

      const body = (await res.json()) as {
        location?: ProjectedAttendeeLocation;
        error?: string;
      };

      if (!res.ok) {
        this.emit({
          status: 'error',
          errorMessage: body.error ?? 'Location update rejected.',
        });
        return;
      }

      if (body.location) {
        this.emit({
          status: 'sharing',
          selfLocation: body.location,
          lastUpdatedAt: body.location.timestamp,
          errorMessage: null,
        });
      }
    } catch {
      if (!this.active || this.generation !== myGeneration) {
        return;
      }
      this.emit({
        status: 'error',
        errorMessage: 'Failed to send location update to server.',
      });
    }
  }

  private async handleProviderError(
    err: LocationProviderError,
    token: string,
    myGeneration: number,
  ): Promise<void> {
    if (!this.active || this.generation !== myGeneration) {
      return;
    }

    if (err.code === 'permission_denied') {
      this.generation += 1;
      this.active = false;
      this.sessionToken = null;
      this.emit({
        status: 'denied',
        attendeeId: null,
        selfLocation: null,
        lastUpdatedAt: null,
        errorMessage: err.message,
      });
      await this.stopWatchHandle();
      await this.revokeToken(token);
      return;
    }

    this.emit({
      status: err.code === 'unavailable' ? 'unavailable' : 'error',
      errorMessage: err.message,
    });
  }
}
