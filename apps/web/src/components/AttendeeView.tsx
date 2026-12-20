import { useMemo, useState } from 'react';
import type { FacilityCategory, VenueGraph } from '@plexus/engine';
import type { SimulationStreamState } from '../hooks/useSimulationStream';
import { VenueMap } from './VenueMap';

interface AttendeeViewProps {
  venue: VenueGraph;
  stream: SimulationStreamState;
}

const FILTER_OPTIONS: Array<{ label: string; value: 'all' | FacilityCategory }> = [
  { label: 'All', value: 'all' },
  { label: 'Stages', value: 'stage' },
  { label: 'Food', value: 'food' },
  { label: 'Washrooms', value: 'washroom' },
  { label: 'Medical', value: 'medical' },
];

export function AttendeeView({ venue, stream }: AttendeeViewProps) {
  const { snapshot } = stream;
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('fac-food-village');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FacilityCategory>('all');

  const filteredFacilities = useMemo(() => {
    if (categoryFilter === 'all') return venue.facilities;
    return venue.facilities.filter((f) => f.category === categoryFilter);
  }, [venue.facilities, categoryFilter]);

  const selectedFacility = useMemo(
    () =>
      venue.facilities.find((f) => f.nodeId === selectedNodeId || f.id === selectedNodeId) ?? null,
    [venue.facilities, selectedNodeId],
  );

  const selectedNode = useMemo(
    () => venue.nodes.find((n) => n.id === (selectedFacility?.nodeId ?? selectedNodeId)) ?? null,
    [venue.nodes, selectedFacility, selectedNodeId],
  );

  const activeNodeId = selectedFacility?.nodeId ?? selectedNode?.id ?? null;
  const nodeOcc = activeNodeId ? (snapshot?.nodeOccupancy?.[activeNodeId] ?? 0) : 0;

  return (
    <div className="experience-layout">
      <div className="sim-notice">
        <span className="sim-badge">SIMULATED VENUE FEED</span>
        <span>
          Explore {venue.name}, discover facilities, and view live simulated crowd density.
        </span>
      </div>

      <div className="workspace-grid">
        <section className="map-panel" aria-label="Attendee venue map">
          <VenueMap
            venue={venue}
            snapshot={snapshot}
            selectedNodeId={activeNodeId}
            onSelectNode={setSelectedNodeId}
            showHeatmap
            showAgents
          />
        </section>

        <aside className="side-panel" aria-label="Facility discovery and upcoming features">
          <div className="inspector-card">
            <div className="card-header-row">
              <h3>Facility Discovery</h3>
              <span className={`congestion-pill level-${snapshot?.overallCongestion ?? 'low'}`}>
                {(snapshot?.overallCongestion ?? 'low').toUpperCase()}
              </span>
            </div>

            <div className="filter-pills" role="group" aria-label="Filter facilities">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`filter-pill ${categoryFilter === opt.value ? 'active' : ''}`}
                  onClick={() => setCategoryFilter(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <ul className="facility-list">
              {filteredFacilities.map((fac) => {
                const occ = snapshot?.nodeOccupancy?.[fac.nodeId] ?? 0;
                const isSelected = fac.nodeId === activeNodeId;
                return (
                  <li key={fac.id}>
                    <button
                      type="button"
                      className={`facility-item ${isSelected ? 'selected' : ''}`}
                      onClick={() => setSelectedNodeId(fac.nodeId)}
                    >
                      <div>
                        <strong>{fac.name}</strong>
                        <span className="facility-cat">{fac.category}</span>
                      </div>
                      <span className="facility-occ">{occ} nearby</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {selectedFacility && (
            <div className="inspector-card">
              <h3>{selectedFacility.name}</h3>
              <p className="inspector-desc">
                {selectedFacility.description ?? 'Festival facility.'}
              </p>
              <div className="inspector-meta">
                Status: <span>{selectedFacility.isOperational ? 'Open' : 'Closed'}</span> ·
                Simulated Crowd: <span>{nodeOcc}</span>
              </div>
            </div>
          )}

          <div className="inspector-card placeholder-card">
            <h3>Coming in Later Phases</h3>
            <p className="muted">
              <strong>Crowd-Aware Navigation:</strong> Dynamic pathfinding around congested walkways.
            </p>
            <p className="muted">
              <strong>Crowd Connect:</strong> Opt-in friend location sharing &amp; meetup pins.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
