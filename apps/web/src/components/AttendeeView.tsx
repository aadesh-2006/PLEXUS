import { useMemo, useState } from 'react';
import type { FacilityCategory, VenueGraph } from '@plexus/engine';
import type { LiveLocationState } from '../hooks/useLiveLocationSharing';
import type { SimulationStreamState } from '../hooks/useSimulationStream';
import { VenueMap } from './VenueMap';

interface AttendeeViewProps {
  venue: VenueGraph;
  stream: SimulationStreamState;
  liveLocation: LiveLocationState;
}

const FILTER_OPTIONS: Array<{ label: string; value: 'all' | FacilityCategory }> = [
  { label: 'All', value: 'all' },
  { label: 'Stages', value: 'stage' },
  { label: 'Food', value: 'food' },
  { label: 'Washrooms', value: 'washroom' },
  { label: 'Medical', value: 'medical' },
];

export function AttendeeView({ venue, stream, liveLocation }: AttendeeViewProps) {
  const { mode, snapshot } = stream;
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

  const isSharingActive =
    liveLocation.status === 'sharing' || liveLocation.status === 'requesting';

  return (
    <div className="experience-layout">
      <div className="workspace-grid">
        <section className="map-panel" aria-label="Attendee venue map">
          <VenueMap
            venue={venue}
            snapshot={snapshot}
            selectedNodeId={activeNodeId}
            onSelectNode={setSelectedNodeId}
            showHeatmap
            showAgents={mode === 'simulation'}
            selfLocation={liveLocation.selfLocation}
          />
        </section>

        <aside className="side-panel" aria-label="Location sharing and facility discovery">
          <div className="inspector-card">
            <div className="card-header-row">
              <h3>Live Location Sharing</h3>
              <span className={`sharing-pill status-${liveLocation.status}`}>
                {liveLocation.status === 'sharing'
                  ? 'Sharing'
                  : liveLocation.status === 'requesting'
                    ? 'Requesting...'
                    : liveLocation.status === 'denied'
                      ? 'Denied'
                      : liveLocation.status === 'unavailable'
                        ? 'Unavailable'
                        : liveLocation.status === 'error'
                          ? 'Error'
                          : 'Off'}
              </span>
            </div>

            <p className="muted">
              Opt-in only. Your precise location is never shown to organizers or unrelated attendees.
              Browser geolocation may be unreliable indoors.
            </p>

            <div className="sharing-actions">
              {!isSharingActive ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void liveLocation.startSharing()}
                >
                  Share My Location
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void liveLocation.stopSharing()}
                >
                  Stop Sharing
                </button>
              )}
            </div>

            {liveLocation.selfLocation && (
              <div className="inspector-meta" style={{ marginTop: '0.6rem' }}>
                Accuracy: <strong>±{Math.round(liveLocation.selfLocation.accuracyMeters)} m</strong> ·
                Venue Bounds:{' '}
                <strong>
                  {!liveLocation.selfLocation.geoConfigured
                    ? 'Not Configured'
                    : liveLocation.selfLocation.insideVenueBounds
                      ? 'Inside'
                      : 'Outside (Remote)'}
                </strong>
              </div>
            )}

            {liveLocation.errorMessage && (
              <p className="sharing-error" role="status">
                {liveLocation.errorMessage}
              </p>
            )}
          </div>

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
                Crowd Nearby: <span>{nodeOcc}</span>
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
