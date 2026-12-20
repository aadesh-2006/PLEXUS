import { useEffect, useMemo, useState } from 'react';
import { VenueMap, type SimulationStreamState } from '@plexus/client-core';
import type { VenueGraph } from '@plexus/engine';

interface OrganizerViewProps {
  venue: VenueGraph;
  stream: SimulationStreamState;
}

export function OrganizerView({ venue, stream }: OrganizerViewProps) {
  const { mode, snapshot, running, population, sendControl, updatePopulation } = stream;
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('stage-aurora');
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [pendingPop, setPendingPop] = useState(population);

  useEffect(() => {
    setPendingPop(population);
  }, [population]);

  const crowdedZonesCount = useMemo(() => {
    if (!snapshot) return 0;
    const crowdedCells = snapshot.densityCells.filter(
      (c) => c.congestionLevel === 'high' || c.congestionLevel === 'critical',
    ).length;
    const crowdedEdges = venue.edges.filter((edge) => {
      const occ = snapshot.edgeOccupancy?.[edge.id] ?? 0;
      const cap = Math.max(10, Math.floor((edge.distanceMeters * edge.widthMeters) / 4));
      return occ / cap >= 0.45;
    }).length;
    return crowdedCells + crowdedEdges;
  }, [snapshot, venue.edges]);

  const selectedNode = useMemo(
    () => venue.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [venue.nodes, selectedNodeId],
  );

  const selectedFacility = useMemo(
    () => venue.facilities.find((f) => f.nodeId === selectedNodeId) ?? null,
    [venue.facilities, selectedNodeId],
  );

  const selectedOccupancy = selectedNodeId ? (snapshot?.nodeOccupancy?.[selectedNodeId] ?? 0) : 0;

  return (
    <div className="experience-layout">
      <section className="kpi-grid" aria-label="Organizer metrics">
        <div className="kpi-card">
          <span className="kpi-label">
            {mode === 'live' ? 'Live Sharing Attendees' : 'Simulated Attendees'}
          </span>
          <span className="kpi-value">
            {snapshot?.totalAgents ?? (mode === 'live' ? 0 : population)}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Overall Congestion</span>
          <span className={`congestion-pill level-${snapshot?.overallCongestion ?? 'low'}`}>
            {(snapshot?.overallCongestion ?? 'low').toUpperCase()}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Crowded Zones / Paths</span>
          <span className="kpi-value">{crowdedZonesCount}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">
            {mode === 'live' ? 'Telemetry Privacy' : 'Simulation Status'}
          </span>
          <span className="kpi-value mono">
            {mode === 'live'
              ? 'Aggregated Only'
              : `Tick #${snapshot?.tick ?? 0} · ${running ? 'Running' : 'Paused'}`}
          </span>
        </div>
      </section>

      {mode === 'simulation' ? (
        <section className="controls-bar" aria-label="Simulation controls">
          <div className="control-buttons">
            {running ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void sendControl('pause')}
              >
                Pause
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void sendControl('start')}
              >
                Start
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void sendControl('reset')}
            >
              Reset
            </button>
          </div>

          <form
            className="population-control"
            onSubmit={(e) => {
              e.preventDefault();
              void updatePopulation(pendingPop);
            }}
          >
            <label htmlFor="population-slider">
              Population: <strong>{pendingPop}</strong>
            </label>
            <input
              id="population-slider"
              type="range"
              min={20}
              max={600}
              step={10}
              value={pendingPop}
              onChange={(e) => setPendingPop(Number(e.target.value))}
            />
            <button type="submit" className="btn btn-secondary">
              Apply
            </button>
          </form>

          <label className="toggle-label">
            <input
              type="checkbox"
              checked={showHeatmap}
              onChange={(e) => setShowHeatmap(e.target.checked)}
            />
            Density Heatmap
          </label>
        </section>
      ) : (
        <section className="controls-bar" aria-label="Live mode summary">
          <span className="muted">
            Live Mode active — organizer view shows aggregated crowd density and alerts only; individual attendee locations are never exposed.
          </span>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={showHeatmap}
              onChange={(e) => setShowHeatmap(e.target.checked)}
            />
            Density Heatmap
          </label>
        </section>
      )}

      <div className="workspace-grid">
        <section className="map-panel" aria-label="Interactive venue map">
          {!snapshot && (
            <div className="loading-banner" role="status">
              Connecting to crowd telemetry stream...
            </div>
          )}
          <VenueMap
            venue={venue}
            snapshot={snapshot}
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
            showHeatmap={showHeatmap}
            showAgents={mode === 'simulation'}
          />
        </section>

        <aside className="side-panel" aria-label="Zone inspector and alerts">
          <div className="inspector-card">
            <h3>Selected Zone</h3>
            {selectedNode ? (
              <div className="inspector-details">
                <div className="inspector-title">{selectedFacility?.name ?? selectedNode.name}</div>
                <div className="inspector-meta">
                  Type: <span>{selectedNode.type}</span> · Capacity: <span>{selectedNode.capacity}</span>
                </div>
                <div className="inspector-stat">
                  {mode === 'live' ? 'Live' : 'Simulated'} Occupancy:{' '}
                  <strong>{selectedOccupancy}</strong> attendees
                </div>
                {selectedFacility?.description && (
                  <p className="inspector-desc">{selectedFacility.description}</p>
                )}
              </div>
            ) : (
              <p className="muted">Click any node on the map to inspect zone occupancy.</p>
            )}
          </div>

          <div className="inspector-card">
            <h3>Active Congestion Alerts ({snapshot?.activeAlerts.length ?? 0})</h3>
            {snapshot && snapshot.activeAlerts.length > 0 ? (
              <ul className="alert-list">
                {snapshot.activeAlerts.slice(0, 6).map((alert) => (
                  <li key={alert.id} className={`alert-item severity-${alert.severity}`}>
                    <strong>{alert.title}</strong>
                    <span>{alert.message}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No high-density alerts in the current snapshot.</p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
