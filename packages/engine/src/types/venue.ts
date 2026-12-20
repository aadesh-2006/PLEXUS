/**
 * 2D spatial coordinate in meters relative to the venue origin.
 */
export interface Coordinates {
  x: number;
  y: number;
}

export type VenueNodeType =
  | 'entrance'
  | 'exit'
  | 'junction'
  | 'stage'
  | 'facility'
  | 'plaza';

export interface VenueNode {
  id: string;
  name: string;
  type: VenueNodeType;
  position: Coordinates;
  /** Maximum comfortable capacity in number of people. */
  capacity: number;
  /** Optional area in square meters for density calculations. */
  areaSqM?: number;
}

export interface VenueEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  /** Physical path length in meters. */
  distanceMeters: number;
  /** Effective walkable width in meters. */
  widthMeters: number;
  /** Whether movement is permitted in both directions. */
  bidirectional: boolean;
  /** Whether the path is currently open for attendee routing. */
  isOpen: boolean;
}

export type FacilityCategory =
  | 'food'
  | 'washroom'
  | 'medical'
  | 'stage'
  | 'entrance'
  | 'exit'
  | 'info';

export interface Facility {
  id: string;
  name: string;
  category: FacilityCategory;
  nodeId: string;
  position: Coordinates;
  isOperational: boolean;
  capacity?: number;
  description?: string;
}

export interface GeoOrigin {
  latitude: number;
  longitude: number;
}

export interface VenueGraph {
  id: string;
  name: string;
  description: string;
  bounds: {
    widthMeters: number;
    heightMeters: number;
  };
  geoOrigin?: GeoOrigin;
  nodes: VenueNode[];
  edges: VenueEdge[];
  facilities: Facility[];
}
