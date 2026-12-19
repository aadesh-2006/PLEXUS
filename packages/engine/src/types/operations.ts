import type { CongestionLevel } from './crowd.js';
import type { Coordinates } from './venue.js';

export type AlertSeverity = 'info' | 'warning' | 'critical';

export type AlertType =
  | 'congestion_threshold'
  | 'bottleneck_detected'
  | 'incident_reported'
  | 'facility_overloaded';

export interface CongestionAlert {
  id: string;
  type: AlertType;
  severity: AlertSeverity;
  title: string;
  message: string;
  nodeId?: string;
  edgeId?: string;
  congestionLevel: CongestionLevel;
  createdAt: string;
  acknowledged: boolean;
}

export type IncidentType =
  | 'path_closure'
  | 'medical_emergency'
  | 'crowd_surge'
  | 'stage_evacuation'
  | 'weather_hazard';

export type IncidentStatus = 'active' | 'mitigating' | 'resolved';

export interface Incident {
  id: string;
  type: IncidentType;
  status: IncidentStatus;
  title: string;
  description: string;
  location: Coordinates;
  affectedNodeIds: string[];
  affectedEdgeIds: string[];
  reportedAt: string;
  resolvedAt?: string;
}
