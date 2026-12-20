import {
  CrowdSimulation,
  WINTER_FESTIVAL_VENUE,
  type SimulationSnapshot,
} from '@plexus/engine';

export const MIN_SIMULATION_POPULATION = 20;
export const MAX_SIMULATION_POPULATION = 600;

export interface SimulationStatePayload {
  running: boolean;
  population: number;
  tickIntervalMs: number;
  snapshot: SimulationSnapshot;
}

export type SnapshotListener = (payload: SimulationStatePayload) => void;

export class SimulationService {
  private readonly simulation: CrowdSimulation;
  private readonly tickIntervalMs: number;
  private readonly listeners = new Set<SnapshotListener>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(options: { tickIntervalMs?: number; initialPopulation?: number; autoStart?: boolean } = {}) {
    this.tickIntervalMs = Math.max(100, options.tickIntervalMs ?? 500);
    const clampedPop = clampPopulation(options.initialPopulation ?? 350);
    this.simulation = new CrowdSimulation(WINTER_FESTIVAL_VENUE, {
      population: clampedPop,
      tickIntervalMs: this.tickIntervalMs,
    });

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

  public getState(): SimulationStatePayload {
    return {
      running: this.running,
      population: this.simulation.getPopulation(),
      tickIntervalMs: this.tickIntervalMs,
      snapshot: this.simulation.getSnapshot(),
    };
  }

  public start(): SimulationStatePayload {
    if (!this.running) {
      this.running = true;
      this.timer = setInterval(() => {
        const snapshot = this.simulation.step();
        this.broadcast(snapshot);
      }, this.tickIntervalMs);
    }
    const state = this.getState();
    this.broadcast(state.snapshot);
    return state;
  }

  public pause(): SimulationStatePayload {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    const state = this.getState();
    this.broadcast(state.snapshot);
    return state;
  }

  public reset(population?: number): SimulationStatePayload {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    const nextPop = population !== undefined ? clampPopulation(population) : undefined;
    const snapshot = this.simulation.reset(nextPop !== undefined ? { population: nextPop } : {});
    this.broadcast(snapshot);
    return this.getState();
  }

  public setPopulation(population: number): SimulationStatePayload {
    const clamped = clampPopulation(population);
    const wasRunning = this.running;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    this.simulation.setPopulation(clamped);
    if (wasRunning) {
      return this.start();
    }
    const state = this.getState();
    this.broadcast(state.snapshot);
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

  private broadcast(snapshot: SimulationSnapshot): void {
    const payload: SimulationStatePayload = {
      running: this.running,
      population: this.simulation.getPopulation(),
      tickIntervalMs: this.tickIntervalMs,
      snapshot,
    };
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
