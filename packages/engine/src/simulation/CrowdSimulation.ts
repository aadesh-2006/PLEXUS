import type { CongestionLevel, CrowdAgent, CrowdAgentState } from '../types/crowd.js';
import type { CongestionAlert } from '../types/operations.js';
import type { SimulationSnapshot } from '../types/simulation.js';
import type { Coordinates, VenueEdge, VenueGraph, VenueNode } from '../types/venue.js';
import {
  computeOverallCongestion,
  createDensityGrid,
  type DensityGrid,
  updateDensityGrid,
} from './density.js';
import { SeededRng } from './prng.js';

export interface SimulationConfig {
  scenarioId?: string;
  population?: number;
  seed?: number;
  tickIntervalMs?: number;
  cellSizeMeters?: number;
}

interface PathStep {
  edge: VenueEdge;
  fromNodeId: string;
  toNodeId: string;
}

interface InternalAgent {
  id: string;
  position: Coordinates;
  velocity: Coordinates;
  currentNodeId: string;
  targetNodeId: string | null;
  destinationNodeId: string;
  state: CrowdAgentState;
  baseSpeedMps: number;
  lateralFactor: number;
  dwellTicks: number;
  activeEdge: VenueEdge | null;
  edgeFromId: string | null;
  edgeToId: string | null;
  edgeProgress: number;
  remainingPath: PathStep[];
}

const DEFAULT_POPULATION = 350;
const DEFAULT_SEED = 20261219;
const DEFAULT_TICK_MS = 500;
const DEFAULT_CELL_SIZE_METERS = 25;

export class CrowdSimulation {
  private readonly venue: VenueGraph;
  private readonly scenarioId: string;
  private readonly tickIntervalMs: number;
  private readonly nodeById = new Map<string, VenueNode>();
  private readonly edgeById = new Map<string, VenueEdge>();
  private readonly edgeOpenOverrides = new Map<string, boolean>();
  private readonly entranceNodeIds: string[] = [];
  private readonly exitNodeIds: string[] = [];
  private readonly stageNodeIds: string[] = [];
  private readonly facilityNodeIds: string[] = [];
  private readonly plazaNodeIds: string[] = [];

  private seed: number;
  private population: number;
  private rng: SeededRng;
  private tick = 0;
  private agents: InternalAgent[] = [];
  private positionsBuffer: Coordinates[] = [];
  private densityGrid: DensityGrid;
  private nodeOccupancy: Record<string, number> = {};
  private edgeOccupancy: Record<string, number> = {};
  private activeAlerts: CongestionAlert[] = [];

  constructor(venue: VenueGraph, config: SimulationConfig = {}) {
    this.venue = venue;
    this.scenarioId = config.scenarioId ?? `sim-${venue.id}`;
    this.seed = config.seed ?? DEFAULT_SEED;
    this.population = clampPopulation(config.population ?? DEFAULT_POPULATION);
    this.tickIntervalMs = Math.max(100, config.tickIntervalMs ?? DEFAULT_TICK_MS);
    this.rng = new SeededRng(this.seed);
    this.densityGrid = createDensityGrid(venue, config.cellSizeMeters ?? DEFAULT_CELL_SIZE_METERS);

    this.indexVenue();
    this.initializeAgents();
    this.recomputeMetrics();
  }

  private indexVenue(): void {
    for (const node of this.venue.nodes) {
      this.nodeById.set(node.id, node);
      this.nodeOccupancy[node.id] = 0;

      if (node.type === 'entrance') this.entranceNodeIds.push(node.id);
      else if (node.type === 'exit') this.exitNodeIds.push(node.id);
      else if (node.type === 'stage') this.stageNodeIds.push(node.id);
      else if (node.type === 'facility') this.facilityNodeIds.push(node.id);
      else if (node.type === 'plaza') this.plazaNodeIds.push(node.id);
    }

    for (const edge of this.venue.edges) {
      this.edgeById.set(edge.id, edge);
      this.edgeOccupancy[edge.id] = 0;
    }
  }

  private isEdgeOpen(edge: VenueEdge): boolean {
    return this.edgeOpenOverrides.get(edge.id) ?? edge.isOpen;
  }

  public isEdgeCurrentlyOpen(edgeId: string): boolean {
    const edge = this.edgeById.get(edgeId);
    if (!edge) return false;
    return this.isEdgeOpen(edge);
  }

  /**
   * Dynamically opens or closes an edge without mutating the source VenueGraph fixture.
   * Agents that have not yet departed onto a newly closed edge (edgeProgress === 0)
   * re-route immediately; agents already in transit (edgeProgress > 0) finish clearing
   * the edge to its target node before re-routing (never teleported).
   */
  public setEdgeOpen(edgeId: string, isOpen: boolean): void {
    if (!this.edgeById.has(edgeId)) return;
    this.edgeOpenOverrides.set(edgeId, isOpen);
  }

  public getTick(): number {
    return this.tick;
  }

  public getPopulation(): number {
    return this.population;
  }

  public getSeed(): number {
    return this.seed;
  }

  public reset(options: { population?: number; seed?: number } = {}): SimulationSnapshot {
    if (options.population !== undefined) {
      this.population = clampPopulation(options.population);
    }
    if (options.seed !== undefined) {
      this.seed = options.seed;
    }
    this.tick = 0;
    this.edgeOpenOverrides.clear();
    this.rng = new SeededRng(this.seed);
    this.initializeAgents();
    this.recomputeMetrics();
    return this.getSnapshot();
  }

  public setPopulation(population: number): SimulationSnapshot {
    return this.reset({ population });
  }

  private initializeAgents(): void {
    this.agents = new Array<InternalAgent>(this.population);
    this.positionsBuffer = new Array<Coordinates>(this.population);

    const spawnCandidates = this.venue.nodes.filter((n) => n.type !== 'exit');
    const allNodes = spawnCandidates.length > 0 ? spawnCandidates : this.venue.nodes;

    for (let i = 0; i < this.population; i++) {
      const startNode = this.rng.pick(allNodes);
      const destinationNodeId = this.pickDestination(startNode.id);
      const path = this.findShortestPath(startNode.id, destinationNodeId);

      const jitterX = this.rng.nextRange(-6, 6);
      const jitterY = this.rng.nextRange(-6, 6);
      const position: Coordinates = {
        x: clamp(startNode.position.x + jitterX, 0, this.venue.bounds.widthMeters),
        y: clamp(startNode.position.y + jitterY, 0, this.venue.bounds.heightMeters),
      };

      const isExiting = this.exitNodeIds.includes(destinationNodeId);
      const agent: InternalAgent = {
        id: `agent-${String(i + 1).padStart(4, '0')}`,
        position,
        velocity: { x: 0, y: 0 },
        currentNodeId: startNode.id,
        targetNodeId: path[0]?.toNodeId ?? null,
        destinationNodeId,
        state: path.length > 0 ? (isExiting ? 'exiting' : 'moving') : 'dwelling',
        baseSpeedMps: this.rng.nextRange(1.3, 2.2),
        lateralFactor: this.rng.nextRange(-0.35, 0.35),
        dwellTicks: path.length > 0 ? 0 : this.rng.nextInt(8) + 2,
        activeEdge: null,
        edgeFromId: null,
        edgeToId: null,
        edgeProgress: 0,
        remainingPath: path,
      };

      if (path.length > 0) {
        const firstStep = path.shift()!;
        agent.activeEdge = firstStep.edge;
        agent.edgeFromId = firstStep.fromNodeId;
        agent.edgeToId = firstStep.toNodeId;
        agent.targetNodeId = firstStep.toNodeId;
        // Stagger initial progress along the first edge so tick 0 looks natural
        agent.edgeProgress = this.rng.nextRange(0, 0.85);
        this.updateAgentPositionOnEdge(agent, 0);
      }

      this.agents[i] = agent;
      this.positionsBuffer[i] = agent.position;
    }
  }

  public step(): SimulationSnapshot {
    this.tick += 1;
    const dtSeconds = this.tickIntervalMs / 1000;

    for (let i = 0; i < this.agents.length; i++) {
      const agent = this.agents[i]!;
      this.stepAgent(agent, dtSeconds);
    }

    this.recomputeMetrics();
    return this.getSnapshot();
  }

  private stepAgent(agent: InternalAgent, dtSeconds: number): void {
    if (agent.state === 'dwelling') {
      agent.velocity.x = 0;
      agent.velocity.y = 0;
      agent.dwellTicks -= 1;

      if (agent.dwellTicks <= 0) {
        // If dwelling at an exit, re-enter from an entrance to keep population steady
        if (this.exitNodeIds.includes(agent.currentNodeId) && this.entranceNodeIds.length > 0) {
          const entranceId = this.rng.pick(this.entranceNodeIds);
          const entranceNode = this.nodeById.get(entranceId);
          if (entranceNode) {
            agent.currentNodeId = entranceId;
            agent.position.x = entranceNode.position.x;
            agent.position.y = entranceNode.position.y;
          }
        }
        this.assignNewDestination(agent);
      }
      return;
    }

    if (!agent.activeEdge || !agent.edgeFromId || !agent.edgeToId) {
      this.assignNewDestination(agent);
      return;
    }

    // If the edge was closed before the agent departed, re-route from current node
    if (!this.isEdgeOpen(agent.activeEdge) && agent.edgeProgress === 0) {
      this.assignNewDestination(agent);
      return;
    }

    const edge = agent.activeEdge;
    const currentOcc = this.edgeOccupancy[edge.id] ?? 0;
    const capacityApprox = Math.max(10, Math.floor((edge.distanceMeters * edge.widthMeters) / 4));
    const loadRatio = currentOcc / capacityApprox;
    const speedFactor = loadRatio > 0.85 ? 0.55 : loadRatio > 0.5 ? 0.78 : 1;

    const deltaProgress = (agent.baseSpeedMps * speedFactor * dtSeconds) / edge.distanceMeters;
    agent.edgeProgress += deltaProgress;

    if (agent.edgeProgress >= 1) {
      // Arrived at target node of this edge
      agent.currentNodeId = agent.edgeToId;
      const arrivedNode = this.nodeById.get(agent.currentNodeId);
      if (arrivedNode) {
        agent.position.x = clamp(
          arrivedNode.position.x + this.rng.nextRange(-4, 4),
          0,
          this.venue.bounds.widthMeters,
        );
        agent.position.y = clamp(
          arrivedNode.position.y + this.rng.nextRange(-4, 4),
          0,
          this.venue.bounds.heightMeters,
        );
      }
      agent.edgeProgress = 0;
      agent.activeEdge = null;
      agent.edgeFromId = null;
      agent.edgeToId = null;

      if (agent.currentNodeId === agent.destinationNodeId || agent.remainingPath.length === 0) {
        agent.state = 'dwelling';
        agent.targetNodeId = null;
        agent.velocity.x = 0;
        agent.velocity.y = 0;
        agent.dwellTicks = this.pickDwellTicks(agent.currentNodeId);
      } else {
        const nextStep = agent.remainingPath.shift()!;
        if (!this.isEdgeOpen(nextStep.edge)) {
          this.assignNewDestination(agent);
        } else {
          agent.activeEdge = nextStep.edge;
          agent.edgeFromId = nextStep.fromNodeId;
          agent.edgeToId = nextStep.toNodeId;
          agent.targetNodeId = nextStep.toNodeId;
        }
      }
      return;
    }

    this.updateAgentPositionOnEdge(agent, agent.baseSpeedMps * speedFactor);
  }

  private updateAgentPositionOnEdge(agent: InternalAgent, speedMps: number): void {
    if (!agent.edgeFromId || !agent.edgeToId || !agent.activeEdge) return;
    const fromNode = this.nodeById.get(agent.edgeFromId);
    const toNode = this.nodeById.get(agent.edgeToId);
    if (!fromNode || !toNode) return;

    const dx = toNode.position.x - fromNode.position.x;
    const dy = toNode.position.y - fromNode.position.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const lateralOffset = agent.lateralFactor * agent.activeEdge.widthMeters;

    agent.position.x = clamp(
      fromNode.position.x + dx * agent.edgeProgress + nx * lateralOffset,
      0,
      this.venue.bounds.widthMeters,
    );
    agent.position.y = clamp(
      fromNode.position.y + dy * agent.edgeProgress + ny * lateralOffset,
      0,
      this.venue.bounds.heightMeters,
    );

    agent.velocity.x = Number(((dx / len) * speedMps).toFixed(2));
    agent.velocity.y = Number(((dy / len) * speedMps).toFixed(2));
  }

  private assignNewDestination(agent: InternalAgent): void {
    const destinationNodeId = this.pickDestination(agent.currentNodeId);
    const path = this.findShortestPath(agent.currentNodeId, destinationNodeId);

    if (path.length === 0) {
      agent.state = 'dwelling';
      agent.targetNodeId = null;
      agent.activeEdge = null;
      agent.edgeFromId = null;
      agent.edgeToId = null;
      agent.dwellTicks = 4;
      return;
    }

    const firstStep = path.shift()!;
    agent.destinationNodeId = destinationNodeId;
    agent.remainingPath = path;
    agent.activeEdge = firstStep.edge;
    agent.edgeFromId = firstStep.fromNodeId;
    agent.edgeToId = firstStep.toNodeId;
    agent.targetNodeId = firstStep.toNodeId;
    agent.edgeProgress = 0;
    agent.state = this.exitNodeIds.includes(destinationNodeId) ? 'exiting' : 'moving';
  }

  private pickDestination(excludeNodeId: string): string {
    const roll = this.rng.next();
    let pool: string[] = [];

    if (roll < 0.42 && this.stageNodeIds.length > 0) {
      pool = this.stageNodeIds;
    } else if (roll < 0.72 && this.facilityNodeIds.length > 0) {
      pool = this.facilityNodeIds;
    } else if (roll < 0.9 && this.plazaNodeIds.length > 0) {
      pool = this.plazaNodeIds;
    } else if (this.exitNodeIds.length > 0) {
      pool = this.exitNodeIds;
    }

    const filtered = pool.filter((id) => id !== excludeNodeId);
    if (filtered.length > 0) {
      return this.rng.pick(filtered);
    }

    const fallback = this.venue.nodes.filter((n) => n.id !== excludeNodeId).map((n) => n.id);
    return fallback.length > 0 ? this.rng.pick(fallback) : excludeNodeId;
  }

  private pickDwellTicks(nodeId: string): number {
    const node = this.nodeById.get(nodeId);
    if (!node) return 6;
    if (node.type === 'stage') return this.rng.nextInt(14) + 8;
    if (node.type === 'facility') return this.rng.nextInt(8) + 4;
    if (node.type === 'exit') return 2;
    return this.rng.nextInt(6) + 3;
  }

  private findShortestPath(fromNodeId: string, toNodeId: string): PathStep[] {
    if (fromNodeId === toNodeId) return [];

    const distances = new Map<string, number>();
    const previous = new Map<string, PathStep>();
    const unvisited = new Set<string>();

    for (const node of this.venue.nodes) {
      distances.set(node.id, Number.POSITIVE_INFINITY);
      unvisited.add(node.id);
    }
    distances.set(fromNodeId, 0);

    while (unvisited.size > 0) {
      let currentId: string | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const id of unvisited) {
        const d = distances.get(id) ?? Number.POSITIVE_INFINITY;
        if (d < bestDist) {
          bestDist = d;
          currentId = id;
        }
      }

      if (currentId === null || bestDist === Number.POSITIVE_INFINITY || currentId === toNodeId) {
        break;
      }
      unvisited.delete(currentId);

      for (const edge of this.venue.edges) {
        if (!this.isEdgeOpen(edge)) continue;

        let neighborId: string | null = null;
        if (edge.fromNodeId === currentId) {
          neighborId = edge.toNodeId;
        } else if (edge.bidirectional && edge.toNodeId === currentId) {
          neighborId = edge.fromNodeId;
        }

        if (!neighborId || !unvisited.has(neighborId)) continue;

        const candidateDist = bestDist + edge.distanceMeters;
        if (candidateDist < (distances.get(neighborId) ?? Number.POSITIVE_INFINITY)) {
          distances.set(neighborId, candidateDist);
          previous.set(neighborId, {
            edge,
            fromNodeId: currentId,
            toNodeId: neighborId,
          });
        }
      }
    }

    if (!previous.has(toNodeId)) return [];

    const steps: PathStep[] = [];
    let cursor = toNodeId;
    while (cursor !== fromNodeId) {
      const step = previous.get(cursor);
      if (!step) break;
      steps.push(step);
      cursor = step.fromNodeId;
    }
    steps.reverse();
    return steps;
  }

  private recomputeMetrics(): void {
    for (const node of this.venue.nodes) {
      this.nodeOccupancy[node.id] = 0;
    }
    for (const edge of this.venue.edges) {
      this.edgeOccupancy[edge.id] = 0;
    }

    for (let i = 0; i < this.agents.length; i++) {
      const agent = this.agents[i]!;
      this.positionsBuffer[i] = agent.position;

      if (agent.activeEdge) {
        this.edgeOccupancy[agent.activeEdge.id] =
          (this.edgeOccupancy[agent.activeEdge.id] ?? 0) + 1;
      } else {
        this.nodeOccupancy[agent.currentNodeId] =
          (this.nodeOccupancy[agent.currentNodeId] ?? 0) + 1;
      }
    }

    updateDensityGrid(this.densityGrid, this.positionsBuffer);
    this.activeAlerts = this.buildAlerts();
  }

  private buildAlerts(): CongestionAlert[] {
    const alerts: CongestionAlert[] = [];
    const now = new Date().toISOString();

    for (const cell of this.densityGrid.cells) {
      if (cell.congestionLevel === 'critical' || cell.congestionLevel === 'high') {
        alerts.push({
          id: `alert-${cell.id}`,
          type: 'congestion_threshold',
          severity: cell.congestionLevel === 'critical' ? 'critical' : 'warning',
          title:
            cell.congestionLevel === 'critical'
              ? 'High crowd concentration'
              : 'Elevated crowd density',
          message: `${cell.agentCount} simulated attendees in grid (${cell.row}, ${cell.col}).`,
          congestionLevel: cell.congestionLevel,
          createdAt: now,
          acknowledged: false,
        });
      }
    }

    return alerts;
  }

  public getSnapshot(): SimulationSnapshot {
    const agents: CrowdAgent[] = new Array<CrowdAgent>(this.agents.length);
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      agents[i] = {
        id: a.id,
        position: {
          x: Number(a.position.x.toFixed(2)),
          y: Number(a.position.y.toFixed(2)),
        },
        velocity: {
          x: a.velocity.x,
          y: a.velocity.y,
        },
        currentNodeId: a.currentNodeId,
        targetNodeId: a.targetNodeId,
        state: a.state,
      };
    }

    const densityCells = this.densityGrid.cells.map((cell) => ({
      ...cell,
      bounds: { ...cell.bounds },
    }));

    const overallCongestion: CongestionLevel = computeOverallCongestion(densityCells);

    return {
      scenarioId: this.scenarioId,
      tick: this.tick,
      timestamp: new Date().toISOString(),
      totalAgents: this.agents.length,
      agents,
      densityCells,
      activeAlerts: this.activeAlerts,
      activeIncidents: [],
      overallCongestion,
      nodeOccupancy: { ...this.nodeOccupancy },
      edgeOccupancy: { ...this.edgeOccupancy },
    };
  }
}

function clampPopulation(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_POPULATION;
  return Math.max(0, Math.min(2000, Math.round(value)));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
