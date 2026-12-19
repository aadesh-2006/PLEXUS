import type { VenueGraph } from '@plexus/engine';

export interface VenueSummary {
  id: string;
  name: string;
  description: string;
  nodeCount: number;
  edgeCount: number;
  facilityCount: number;
}

export function getVenueSummary(venue: VenueGraph): VenueSummary {
  return {
    id: venue.id,
    name: venue.name,
    description: venue.description,
    nodeCount: venue.nodes.length,
    edgeCount: venue.edges.length,
    facilityCount: venue.facilities.length,
  };
}
