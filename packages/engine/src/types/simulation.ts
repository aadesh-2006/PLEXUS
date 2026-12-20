import type { CongestionLevel, CrowdAgent, DensityCell } from './crowd.js';
import type { LocationSource, OperatingMode } from './location.js';
import type { CongestionAlert, Incident } from './operations.js';
import type { Coordinates, VenueGraph } from './venue.js';

export interface SimulationScenario {
  id: string;
  name: string;
  description: string;
  venue: VenueGraph;
  initialAgentCount: number;
  tickIntervalMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface SimulationSnapshot {
  scenarioId: string;
  mode?: OperatingMode;
  source?: LocationSource;
  tick: number;
  timestamp: string;
  totalAgents: number;
  agents: CrowdAgent[];
  densityCells: DensityCell[];
  activeAlerts: CongestionAlert[];
  activeIncidents: Incident[];
  overallCongestion: CongestionLevel;
  nodeOccupancy?: Record<string, number>;
  edgeOccupancy?: Record<string, number>;
}

export interface RouteRequest {
  fromNodeId: string;
  toNodeId: string;
  avoidCongestion: boolean;
  accessibleOnly?: boolean;
}

export interface RouteSegment {
  edgeId: string;
  fromNodeId: string;
  toNodeId: string;
  distanceMeters: number;
  estimatedTimeSeconds: number;
  congestionLevel: CongestionLevel;
}

export interface RouteResult {
  request: RouteRequest;
  reachable: boolean;
  nodeIds: string[];
  waypoints: Coordinates[];
  segments: RouteSegment[];
  totalDistanceMeters: number;
  estimatedTimeSeconds: number;
  maxCongestionLevel: CongestionLevel;
}
