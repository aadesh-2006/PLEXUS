import { useMemo } from 'react';
import type {
  CongestionLevel,
  Facility,
  ProjectedAttendeeLocation,
  SimulationSnapshot,
  VenueGraph,
  VenueNode,
} from '@plexus/engine';

export interface VenueMapProps {
  venue: VenueGraph;
  snapshot: SimulationSnapshot | null;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  showHeatmap?: boolean;
  showAgents?: boolean;
  selfLocation?: ProjectedAttendeeLocation | null;
}

const HEATMAP_FILL: Record<CongestionLevel, string> = {
  low: 'rgba(5, 150, 105, 0.08)',
  moderate: 'rgba(217, 119, 6, 0.16)',
  high: 'rgba(234, 88, 12, 0.25)',
  critical: 'rgba(220, 38, 38, 0.32)',
};

const NODE_COLORS: Record<VenueNode['type'], string> = {
  stage: '#111827',
  facility: '#059669',
  entrance: '#374151',
  exit: '#dc2626',
  plaza: '#4b5563',
  junction: '#6b7280',
};

export function VenueMap({
  venue,
  snapshot,
  selectedNodeId,
  onSelectNode,
  showHeatmap = true,
  showAgents = true,
  selfLocation = null,
}: VenueMapProps) {
  const nodeById = useMemo(() => {
    const map = new Map<string, VenueNode>();
    for (const node of venue.nodes) {
      map.set(node.id, node);
    }
    return map;
  }, [venue.nodes]);

  const facilityByNodeId = useMemo(() => {
    const map = new Map<string, Facility>();
    for (const fac of venue.facilities) {
      map.set(fac.nodeId, fac);
    }
    return map;
  }, [venue.facilities]);

  const padX = 36;
  const padY = 26;
  const viewBox = `-${padX} -${padY} ${venue.bounds.widthMeters + padX * 2} ${venue.bounds.heightMeters + padY * 2}`;

  return (
    <div className="map-wrapper">
      <svg
        className="venue-svg"
        viewBox={viewBox}
        role="img"
        aria-label={`${venue.name} live simulated crowd map`}
      >
        {/* Venue perimeter */}
        <rect
          x={0}
          y={0}
          width={venue.bounds.widthMeters}
          height={venue.bounds.heightMeters}
          rx={6}
          fill="#f8fafc"
          stroke="#cbd5e1"
          strokeWidth={1.25}
        />

        {/* Subtle 50m architectural reference grid */}
        {[50, 100, 150, 200, 250, 300, 350].map((gx) => (
          <line
            key={`gx-${gx}`}
            x1={gx}
            y1={0}
            x2={gx}
            y2={venue.bounds.heightMeters}
            stroke="#eef2f6"
            strokeWidth={0.75}
          />
        ))}
        {[50, 100, 150, 200, 250].map((gy) => (
          <line
            key={`gy-${gy}`}
            x1={0}
            y1={gy}
            x2={venue.bounds.widthMeters}
            y2={gy}
            stroke="#eef2f6"
            strokeWidth={0.75}
          />
        ))}

        {/* Spatial density heatmap cells */}
        {showHeatmap &&
          snapshot?.densityCells.map((cell) => {
            if (cell.agentCount === 0) return null;
            return (
              <rect
                key={cell.id}
                x={cell.bounds.minX}
                y={cell.bounds.minY}
                width={cell.bounds.maxX - cell.bounds.minX}
                height={cell.bounds.maxY - cell.bounds.minY}
                fill={HEATMAP_FILL[cell.congestionLevel]}
              />
            );
          })}

        {/* Venue paths (edges) */}
        {venue.edges.map((edge) => {
          const from = nodeById.get(edge.fromNodeId);
          const to = nodeById.get(edge.toNodeId);
          if (!from || !to) return null;

          const edgeOcc = snapshot?.edgeOccupancy?.[edge.id] ?? 0;
          const capacityApprox = Math.max(10, Math.floor((edge.distanceMeters * edge.widthMeters) / 4));
          const ratio = edgeOcc / capacityApprox;

          let stroke = '#cbd5e1';
          if (!edge.isOpen) stroke = '#dc2626';
          else if (ratio >= 0.8) stroke = '#dc2626';
          else if (ratio >= 0.45) stroke = '#d97706';

          return (
            <line
              key={edge.id}
              x1={from.position.x}
              y1={from.position.y}
              x2={to.position.x}
              y2={to.position.y}
              stroke={stroke}
              strokeWidth={Math.max(2, edge.widthMeters * 0.45)}
              strokeLinecap="round"
              strokeDasharray={edge.isOpen ? undefined : '4 4'}
              opacity={0.95}
            />
          );
        })}

        {/* Simulated crowd agents */}
        {showAgents &&
          snapshot?.agents.map((agent) => {
            const fill =
              agent.state === 'dwelling'
                ? '#d97706'
                : agent.state === 'exiting'
                  ? '#dc2626'
                  : '#334155';

            return (
              <circle
                key={agent.id}
                cx={agent.position.x}
                cy={agent.position.y}
                r={1.65}
                fill={fill}
                opacity={0.82}
              />
            );
          })}

        {/* Venue nodes & facilities */}
        {venue.nodes.map((node) => {
          const isSelected = node.id === selectedNodeId;
          const facility = facilityByNodeId.get(node.id);
          const color = NODE_COLORS[node.type];
          const radius = node.type === 'stage' ? 8.5 : node.type === 'plaza' ? 7.5 : 6;
          const occ = snapshot?.nodeOccupancy?.[node.id] ?? 0;
          const labelLayout = getNodeLabelLayout(node, radius);

          return (
            <g
              key={node.id}
              className="venue-node-group"
              onClick={() => onSelectNode(node.id)}
              role="button"
              tabIndex={0}
              aria-label={`${node.name} (${occ} simulated attendees)`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectNode(node.id);
                }
              }}
            >
              {isSelected && (
                <circle
                  cx={node.position.x}
                  cy={node.position.y}
                  r={radius + 4}
                  fill="none"
                  stroke="#111827"
                  strokeWidth={1.4}
                  strokeDasharray="2.5 2"
                />
              )}
              <circle
                cx={node.position.x}
                cy={node.position.y}
                r={radius}
                fill="#ffffff"
                stroke={color}
                strokeWidth={2}
              />
              <text
                x={labelLayout.x}
                y={labelLayout.y}
                textAnchor={labelLayout.anchor}
                className="venue-node-label"
              >
                {facility ? facility.name : node.name}
              </text>
            </g>
          );
        })}

        {/* Attendee's own live location (when shared and inside venue bounds) */}
        {selfLocation && selfLocation.insideVenueBounds && (
          <g className="self-location-marker" aria-label="Your live location">
            <circle
              cx={selfLocation.x}
              cy={selfLocation.y}
              r={Math.min(35, Math.max(6, selfLocation.accuracyMeters * 0.4))}
              fill="rgba(5, 150, 105, 0.14)"
              stroke="#059669"
              strokeWidth={1}
              strokeDasharray="2 2"
            />
            <circle
              cx={selfLocation.x}
              cy={selfLocation.y}
              r={4.2}
              fill="#059669"
              stroke="#ffffff"
              strokeWidth={1.6}
            />
            <text
              x={selfLocation.x}
              y={selfLocation.y - 8}
              textAnchor="middle"
              className="venue-node-label"
            >
              You (Live)
            </text>
          </g>
        )}
      </svg>

      {selfLocation && !selfLocation.geoConfigured && (
        <div className="remote-gps-note">
          Live venue mapping is not configured for this venue (no geographic origin).
        </div>
      )}

      {selfLocation && selfLocation.geoConfigured && !selfLocation.insideVenueBounds && (
        <div className="remote-gps-note">
          Your live GPS position is outside the demo venue perimeter (remote test mode).
        </div>
      )}

      <div className="map-legend" aria-label="Map legend">
        <div className="legend-group">
          <span className="legend-title">Heatmap</span>
          <span className="legend-item">
            <span className="swatch swatch-low" /> Low
          </span>
          <span className="legend-item">
            <span className="swatch swatch-moderate" /> Moderate
          </span>
          <span className="legend-item">
            <span className="swatch swatch-high" /> High
          </span>
          <span className="legend-item">
            <span className="swatch swatch-critical" /> Critical
          </span>
        </div>

        {showAgents && (
          <div className="legend-group">
            <span className="legend-title">Simulated Agents</span>
            <span className="legend-item">
              <span className="dot dot-moving" /> Moving
            </span>
            <span className="legend-item">
              <span className="dot dot-dwelling" /> Dwelling
            </span>
            <span className="legend-item">
              <span className="dot dot-exiting" /> Exiting
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function getNodeLabelLayout(
  node: VenueNode,
  radius: number,
): { x: number; y: number; anchor: 'start' | 'middle' | 'end' } {
  if (node.id === 'gate-north') {
    return { x: node.position.x - radius - 5, y: node.position.y + 3, anchor: 'end' };
  }
  if (node.id === 'facility-medical-north') {
    return { x: node.position.x, y: node.position.y - radius - 6, anchor: 'middle' };
  }
  if (node.id === 'facility-washrooms-east') {
    return { x: node.position.x, y: node.position.y + radius + 11, anchor: 'middle' };
  }
  if (node.id === 'gate-south') {
    return { x: node.position.x, y: node.position.y + radius + 11, anchor: 'middle' };
  }
  return { x: node.position.x, y: node.position.y - radius - 6, anchor: 'middle' };
}
