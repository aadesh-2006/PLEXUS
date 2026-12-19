import type { Coordinates } from './venue.js';

export type CongestionLevel = 'low' | 'moderate' | 'high' | 'critical';

export type CrowdAgentState = 'moving' | 'dwelling' | 'queued' | 'exiting';

export interface CrowdAgent {
  id: string;
  position: Coordinates;
  velocity: Coordinates;
  currentNodeId: string;
  targetNodeId: string | null;
  state: CrowdAgentState;
  groupId?: string;
}

export interface DensityCell {
  id: string;
  row: number;
  col: number;
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
  agentCount: number;
  /** People per square meter. */
  densityPerSqM: number;
  congestionLevel: CongestionLevel;
}
