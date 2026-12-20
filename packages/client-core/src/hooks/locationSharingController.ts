import type { ProjectedAttendeeLocation } from '@plexus/engine';

export type SharingStatus =
  | 'idle'
  | 'requesting'
  | 'sharing'
  | 'denied'
  | 'unavailable'
  | 'error';

export interface GeolocationLike {
  watchPosition: (
    success: (pos: GeolocationPosition) => void,
    error?: (err: GeolocationPositionError) => void,
    options?: PositionOptions,
  ) => number;
  clearWatch: (watchId: number) => void;
}

export interface LocationSharingSnapshot {
  status: SharingStatus;
  attendeeId: string | null;
  selfLocation: ProjectedAttendeeLocation | null;
  errorMessage: string | null;
  lastUpdatedAt: string | null;
}

export interface ControllerDeps {
  eventId: string;
  apiBase: string;
  geolocation: GeolocationLike | null;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  minSendIntervalMs?: number;
  onChange: (snapshot: LocationSharingSnapshot) => void;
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

export class LocationSharingController {
  private readonly eventId: string;
  private readonly apiBase: string;
  private readonly geo: GeolocationLike | null;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;
  private readonly minSendIntervalMs: number;
  private readonly onChange: (snapshot: LocationSharingSnapshot) => void;

  private watchId: number | null = null;
  private sessionToken: string | null = null;
  private lastSentAt = 0;
  private generation = 0;
  private active = false;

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
    this.geo = deps.geolocation;
    this.fetchFn = deps.fetchFn ?? fetch;
    this.nowFn = deps.nowFn ?? (() => Date.now());
    this.minSendIntervalMs = deps.minSendIntervalMs ?? 3000;
    this.onChange = deps.onChange;
  }

  public getState(): LocationSharingSnapshot {
    return { ...this.state };
  }

  public getSessionToken(): string | null {
    return this.sessionToken;
  }

  private emit(patch: Partial<LocationSharingSnapshot>): void {
    this.state = { ...this.state, ...patch };
    this.onChange(this.getState());
  }

  private clearWatcher(): void {
    if (this.watchId !== null && this.geo) {
      this.geo.clearWatch(this.watchId);
      this.watchId = null;
    }
  }

  private async revokeToken(token: string | null): Promise<void> {
    if (!token) return;
    try {
      await this.fetchFn(`${this.apiBase}/api/locations/stop`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Best-effort cleanup; server TTL also expires stale live locations
    }
  }

  public async stopSharing(): Promise<void> {
    this.generation += 1;
    this.active = false;
    this.clearWatcher();

    const tokenToRevoke = this.sessionToken;
    this.sessionToken = null;
    this.emit({
      status: 'idle',
      attendeeId: null,
      selfLocation: null,
      errorMessage: null,
      lastUpdatedAt: null,
    });

    await this.revokeToken(tokenToRevoke);
  }

  public dispose(): void {
    this.generation += 1;
    this.active = false;
    this.clearWatcher();
  }

  public async startSharing(): Promise<void> {
    if (!this.geo) {
      this.emit({
        status: 'unavailable',
        errorMessage: 'Browser geolocation is not supported on this device.',
      });
      return;
    }

    this.clearWatcher();
    const priorToken = this.sessionToken;
    this.sessionToken = null;

    this.generation += 1;
    const myGeneration = this.generation;
    this.active = true;
    this.emit({
      status: 'requesting',
      attendeeId: null,
      selfLocation: null,
      errorMessage: null,
      lastUpdatedAt: null,
    });

    if (priorToken) {
      void this.revokeToken(priorToken);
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

    this.watchId = this.geo.watchPosition(
      (pos) => {
        void this.handlePosition(pos, token, myGeneration);
      },
      (err) => {
        void this.handleError(err, token, myGeneration);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 10000,
      },
    );
  }

  private async handlePosition(
    pos: GeolocationPosition,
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

  private async handleError(
    err: GeolocationPositionError,
    token: string,
    myGeneration: number,
  ): Promise<void> {
    if (!this.active || this.generation !== myGeneration) {
      return;
    }

    const mapped = mapGeolocationError(err);
    if (mapped.status === 'denied') {
      // Invalidate this generation so stale callbacks cannot update state,
      // clear local session identity, stop watcher, and revoke the server token.
      this.generation += 1;
      this.active = false;
      this.clearWatcher();
      this.sessionToken = null;
      this.emit({
        status: 'denied',
        attendeeId: null,
        selfLocation: null,
        lastUpdatedAt: null,
        errorMessage: mapped.message,
      });
      await this.revokeToken(token);
      return;
    }

    this.emit({
      status: mapped.status,
      errorMessage: mapped.message,
    });
  }
}
