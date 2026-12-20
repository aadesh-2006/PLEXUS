import { projectLatLngToVenue } from '../location/geoProjection.js';
import {
  computeOverallCongestion,
  createDensityGrid,
  type DensityGrid,
  updateDensityGrid,
} from '../simulation/density.js';
import type { CrowdAgent } from '../types/crowd.js';
import type {
  AttendeeLocationUpdate,
  LocationSource,
  OperatingMode,
  ProjectedAttendeeLocation,
} from '../types/location.js';
import type { CongestionAlert } from '../types/operations.js';
import type { SimulationSnapshot } from '../types/simulation.js';
import type { Coordinates, VenueGraph } from '../types/venue.js';

interface StoredRecord {
  projected: ProjectedAttendeeLocation;
  updatedAtMs: number;
}

export class CrowdIntelligenceEngine {
  private readonly venue: VenueGraph;
  private readonly liveStore = new Map<string, StoredRecord>();
  private readonly simulationStore = new Map<string, StoredRecord>();
  private readonly liveGrid: DensityGrid;
  private readonly simulationGrid: DensityGrid;

  constructor(venue: VenueGraph, cellSizeMeters = 25) {
    this.venue = venue;
    this.liveGrid = createDensityGrid(venue, cellSizeMeters);
    this.simulationGrid = createDensityGrid(venue, cellSizeMeters);
  }

  /**
   * Ingests a single validated location update into its source-isolated store.
   */
  public ingest(update: AttendeeLocationUpdate): ProjectedAttendeeLocation {
    const projectedCoords = projectLatLngToVenue(
      this.venue,
      update.latitude,
      update.longitude,
    );

    const projected: ProjectedAttendeeLocation = {
      attendeeId: update.attendeeId,
      eventId: update.eventId,
      x: projectedCoords.x,
      y: projectedCoords.y,
      insideVenueBounds: projectedCoords.insideVenueBounds,
      geoConfigured: projectedCoords.geoConfigured,
      accuracyMeters: update.accuracyMeters,
      timestamp: update.timestamp,
      source: update.source,
      ...(update.heading !== undefined ? { heading: update.heading } : {}),
      ...(update.speedMps !== undefined ? { speedMps: update.speedMps } : {}),
    };

    const parsedMs = Date.parse(update.timestamp);
    const updatedAtMs = Number.isNaN(parsedMs) ? Date.now() : parsedMs;

    const targetStore = update.source === 'live' ? this.liveStore : this.simulationStore;
    targetStore.set(update.attendeeId, { projected, updatedAtMs });

    return projected;
  }

  /**
   * Replaces the synthetic simulation store with a fresh batch without touching live data.
   */
  public replaceSimulationBatch(updates: readonly AttendeeLocationUpdate[]): void {
    this.simulationStore.clear();
    for (let i = 0; i < updates.length; i++) {
      const update = updates[i]!;
      if (update.source === 'simulation') {
        this.ingest(update);
      }
    }
  }

  public removeAttendee(attendeeId: string, source: LocationSource): boolean {
    const store = source === 'live' ? this.liveStore : this.simulationStore;
    return store.delete(attendeeId);
  }

  public pruneStaleLive(maxAgeMs: number, nowMs: number = Date.now()): number {
    let removed = 0;
    for (const [id, entry] of this.liveStore.entries()) {
      if (nowMs - entry.updatedAtMs > maxAgeMs) {
        this.liveStore.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  public getLiveCount(): number {
    return this.liveStore.size;
  }

  public getSimulationCount(): number {
    return this.simulationStore.size;
  }

  /**
   * Returns a single attendee's own projected live location (caller must authorize access).
   */
  public getAttendeeSelfLocation(attendeeId: string): ProjectedAttendeeLocation | null {
    return this.liveStore.get(attendeeId)?.projected ?? null;
  }

  /**
   * Builds a unified snapshot for the requested operating mode.
   * Privacy: in 'live' mode, individual attendee positions are omitted from `agents`.
   */
  public getSnapshot(
    mode: OperatingMode,
    options: {
      tick?: number;
      edgeOccupancy?: Record<string, number>;
      nodeOccupancyOverride?: Record<string, number>;
    } = {},
  ): SimulationSnapshot {
    const store = mode === 'live' ? this.liveStore : this.simulationStore;
    const grid = mode === 'live' ? this.liveGrid : this.simulationGrid;

    const insidePositions: Coordinates[] = [];
    const nodeOccupancy: Record<string, number> = {};
    for (const node of this.venue.nodes) {
      nodeOccupancy[node.id] = 0;
    }

    const agents: CrowdAgent[] = [];

    for (const { projected } of store.values()) {
      if (projected.insideVenueBounds) {
        insidePositions.push({ x: projected.x, y: projected.y });
        const nearestNodeId = this.findNearestNodeId(projected.x, projected.y);
        if (nearestNodeId) {
          nodeOccupancy[nearestNodeId] = (nodeOccupancy[nearestNodeId] ?? 0) + 1;
        }
      }

      // Only expose individual markers for synthetic simulation data, never real attendees
      if (mode === 'simulation') {
        agents.push({
          id: projected.attendeeId,
          position: { x: projected.x, y: projected.y },
          velocity: { x: 0, y: 0 },
          currentNodeId: this.findNearestNodeId(projected.x, projected.y) ?? this.venue.nodes[0]?.id ?? 'unknown',
          targetNodeId: null,
          state: (projected.speedMps ?? 0) > 0.1 ? 'moving' : 'dwelling',
        });
      }
    }

    updateDensityGrid(grid, insidePositions);
    const densityCells = grid.cells.map((cell) => ({
      ...cell,
      bounds: { ...cell.bounds },
    }));

    const overallCongestion = computeOverallCongestion(densityCells);
    const now = new Date().toISOString();
    const activeAlerts: CongestionAlert[] = [];

    for (const cell of densityCells) {
      if (cell.congestionLevel === 'high' || cell.congestionLevel === 'critical') {
        activeAlerts.push({
          id: `alert-${mode}-${cell.id}`,
          type: 'congestion_threshold',
          severity: cell.congestionLevel === 'critical' ? 'critical' : 'warning',
          title:
            cell.congestionLevel === 'critical'
              ? 'High crowd concentration'
              : 'Elevated crowd density',
          message: `${cell.agentCount} ${mode === 'live' ? 'live' : 'simulated'} attendees in grid (${cell.row}, ${cell.col}).`,
          congestionLevel: cell.congestionLevel,
          createdAt: now,
          acknowledged: false,
        });
      }
    }

    return {
      scenarioId: `${mode}-${this.venue.id}`,
      mode,
      source: mode,
      tick: options.tick ?? 0,
      timestamp: now,
      totalAgents: store.size,
      agents,
      densityCells,
      activeAlerts,
      activeIncidents: [],
      overallCongestion,
      nodeOccupancy: options.nodeOccupancyOverride ?? nodeOccupancy,
      edgeOccupancy: options.edgeOccupancy ?? {},
    };
  }

  private findNearestNodeId(x: number, y: number): string | null {
    let bestId: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const node of this.venue.nodes) {
      const dist = Math.hypot(node.position.x - x, node.position.y - y);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = node.id;
      }
    }
    return bestId;
  }
}
