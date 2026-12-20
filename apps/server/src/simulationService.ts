import {
  CrowdSimulation,
  projectVenueToLatLng,
  WINTER_FESTIVAL_VENUE,
  type AttendeeLocationUpdate,
  type OperatingMode,
  type SimulationSnapshot,
} from '@plexus/engine';
import type { LocationIngestionService } from './locationIngestionService.js';

export const MIN_SIMULATION_POPULATION = 20;
export const MAX_SIMULATION_POPULATION = 600;

export interface SimulationStatePayload {
  mode: OperatingMode;
  running: boolean;
  population: number;
  tickIntervalMs: number;
  snapshot: SimulationSnapshot;
}

export type SnapshotListener = (payload: SimulationStatePayload) => void;

export class SimulationService {
  private readonly simulation: CrowdSimulation;
  private readonly ingestion: LocationIngestionService;
  private readonly tickIntervalMs: number;
  private readonly listeners = new Set<SnapshotListener>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private mode: OperatingMode = 'simulation';
  private lastSimSnapshot: SimulationSnapshot;

  constructor(
    ingestion: LocationIngestionService,
    options: {
      tickIntervalMs?: number;
      initialPopulation?: number;
      autoStart?: boolean;
      initialMode?: OperatingMode;
    } = {},
  ) {
    this.ingestion = ingestion;
    this.tickIntervalMs = Math.max(100, options.tickIntervalMs ?? 500);
    this.mode = options.initialMode ?? 'simulation';
    const clampedPop = clampPopulation(options.initialPopulation ?? 350);

    this.simulation = new CrowdSimulation(WINTER_FESTIVAL_VENUE, {
      population: clampedPop,
      tickIntervalMs: this.tickIntervalMs,
    });

    this.lastSimSnapshot = this.simulation.getSnapshot();
    this.pushSimulationToIngestion(this.lastSimSnapshot);

    if (options.autoStart) {
      this.start();
    }
  }

  public subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getMode(): OperatingMode {
    return this.mode;
  }

  public setMode(mode: OperatingMode): SimulationStatePayload {
    this.mode = mode;
    const state = this.getState();
    this.emitState(state);
    return state;
  }

  public getState(): SimulationStatePayload {
    const snapshot =
      this.mode === 'live'
        ? this.ingestion.getSnapshot('live')
        : this.ingestion.getSnapshot('simulation', {
            tick: this.lastSimSnapshot.tick,
            edgeOccupancy: this.lastSimSnapshot.edgeOccupancy,
            nodeOccupancyOverride: this.lastSimSnapshot.nodeOccupancy,
          });

    return {
      mode: this.mode,
      running: this.running,
      population: this.simulation.getPopulation(),
      tickIntervalMs: this.tickIntervalMs,
      snapshot,
    };
  }

  public broadcastLiveUpdate(): void {
    if (this.mode === 'live') {
      this.emitState(this.getState());
    }
  }

  public start(): SimulationStatePayload {
    if (!this.running) {
      this.running = true;
      this.timer = setInterval(() => {
        this.lastSimSnapshot = this.simulation.step();
        this.pushSimulationToIngestion(this.lastSimSnapshot);
        if (this.mode === 'simulation') {
          this.emitState(this.getState());
        }
      }, this.tickIntervalMs);
    }
    const state = this.getState();
    this.emitState(state);
    return state;
  }

  public pause(): SimulationStatePayload {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    const state = this.getState();
    this.emitState(state);
    return state;
  }

  public reset(population?: number): SimulationStatePayload {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    const nextPop = population !== undefined ? clampPopulation(population) : undefined;
    this.lastSimSnapshot = this.simulation.reset(
      nextPop !== undefined ? { population: nextPop } : {},
    );
    this.pushSimulationToIngestion(this.lastSimSnapshot);
    const state = this.getState();
    this.emitState(state);
    return state;
  }

  public setPopulation(population: number): SimulationStatePayload {
    const clamped = clampPopulation(population);
    const wasRunning = this.running;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    this.lastSimSnapshot = this.simulation.setPopulation(clamped);
    this.pushSimulationToIngestion(this.lastSimSnapshot);
    if (wasRunning) {
      return this.start();
    }
    const state = this.getState();
    this.emitState(state);
    return state;
  }

  public dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    this.listeners.clear();
  }

  private pushSimulationToIngestion(simSnap: SimulationSnapshot): void {
    const timestamp = simSnap.timestamp;
    const updates: AttendeeLocationUpdate[] = simSnap.agents.map((agent) => {
      const coords = projectVenueToLatLng(
        WINTER_FESTIVAL_VENUE,
        agent.position.x,
        agent.position.y,
      );
      const speedMps = Number(Math.hypot(agent.velocity.x, agent.velocity.y).toFixed(2));
      return {
        attendeeId: agent.id,
        eventId: WINTER_FESTIVAL_VENUE.id,
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracyMeters: 4,
        timestamp,
        speedMps,
        source: 'simulation',
      };
    });

    this.ingestion.ingestSimulationBatch(updates);
  }

  private emitState(payload: SimulationStatePayload): void {
    for (const listener of this.listeners) {
      listener(payload);
    }
  }
}

export function isValidPopulation(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= MIN_SIMULATION_POPULATION &&
    value <= MAX_SIMULATION_POPULATION
  );
}

function clampPopulation(value: number): number {
  if (!Number.isFinite(value)) return 350;
  return Math.max(
    MIN_SIMULATION_POPULATION,
    Math.min(MAX_SIMULATION_POPULATION, Math.round(value)),
  );
}
