import {
  CrowdIntelligenceEngine,
  validateLocationUpdate,
  type AttendeeLocationUpdate,
  type OperatingMode,
  type ProjectedAttendeeLocation,
  type SimulationSnapshot,
  type VenueGraph,
} from '@plexus/engine';
import type { AttendeeSession } from './sessionService.js';

export type LiveIngestionResult =
  | { ok: true; location: ProjectedAttendeeLocation }
  | { ok: false; errors: string[] };

/**
 * Unified server-side location ingestion pipeline.
 * Both live browser geolocation updates and synthetic simulation updates
 * enter through this service and are validated before reaching the engine.
 */
export class LocationIngestionService {
  private readonly venue: VenueGraph;
  private readonly engine: CrowdIntelligenceEngine;

  constructor(venue: VenueGraph) {
    this.venue = venue;
    this.engine = new CrowdIntelligenceEngine(venue);
  }

  public ingestLiveUpdate(
    session: AttendeeSession,
    rawPayload: unknown,
  ): LiveIngestionResult {
    const base =
      rawPayload && typeof rawPayload === 'object'
        ? (rawPayload as Record<string, unknown>)
        : {};

    // Never trust client-supplied attendeeId or source; bind them to the server session.
    const candidate = {
      ...base,
      attendeeId: session.attendeeId,
      eventId: session.eventId,
      source: 'live',
      timestamp: typeof base.timestamp === 'string' ? base.timestamp : new Date().toISOString(),
    };

    const validation = validateLocationUpdate(candidate, {
      expectedEventId: this.venue.id,
      expectedSource: 'live',
    });

    if (!validation.valid) {
      return { ok: false, errors: validation.errors };
    }

    const projected = this.engine.ingest(validation.value);
    return { ok: true, location: projected };
  }

  public ingestSimulationBatch(updates: readonly AttendeeLocationUpdate[]): number {
    const validUpdates: AttendeeLocationUpdate[] = [];

    for (let i = 0; i < updates.length; i++) {
      const validation = validateLocationUpdate(updates[i], {
        expectedEventId: this.venue.id,
        expectedSource: 'simulation',
      });
      if (validation.valid) {
        validUpdates.push(validation.value);
      }
    }

    this.engine.replaceSimulationBatch(validUpdates);
    return validUpdates.length;
  }

  public stopLiveSharing(attendeeId: string): boolean {
    return this.engine.removeAttendee(attendeeId, 'live');
  }

  public pruneStaleLive(maxAgeMs = 60_000): number {
    return this.engine.pruneStaleLive(maxAgeMs);
  }

  public getLiveCount(): number {
    return this.engine.getLiveCount();
  }

  public getSimulationCount(): number {
    return this.engine.getSimulationCount();
  }

  public getAttendeeSelfLocation(attendeeId: string): ProjectedAttendeeLocation | null {
    return this.engine.getAttendeeSelfLocation(attendeeId);
  }

  public getSnapshot(
    mode: OperatingMode,
    options?: {
      tick?: number;
      edgeOccupancy?: Record<string, number>;
      nodeOccupancyOverride?: Record<string, number>;
    },
  ): SimulationSnapshot {
    return this.engine.getSnapshot(mode, options);
  }
}
