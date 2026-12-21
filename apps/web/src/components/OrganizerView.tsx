import { useEffect, useMemo, useState } from 'react';
import { VenueMap, type SimulationStreamState } from '@plexus/client-core';
import type { VenueGraph } from '@plexus/engine';
import type { OrganizerAuthState } from '../hooks/useOrganizerAuth';

interface OrganizerViewProps {
  venue: VenueGraph;
  stream: SimulationStreamState;
  auth: OrganizerAuthState;
}

export function OrganizerView({ venue, stream, auth }: OrganizerViewProps) {
  const { mode, snapshot, running, population, sendControl, updatePopulation } = stream;
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('stage-aurora');
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [pendingPop, setPendingPop] = useState(population);
  const [accessKeyInput, setAccessKeyInput] = useState('');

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

  const zoneRows = useMemo(() => {
    return venue.nodes
      .map((node) => {
        const occ = snapshot?.nodeOccupancy?.[node.id] ?? 0;
        const pct = node.capacity > 0 ? Math.min(100, Math.round((occ / node.capacity) * 100)) : 0;
        const facility = venue.facilities.find((f) => f.nodeId === node.id);
        return {
          id: node.id,
          name: facility?.name ?? node.name,
          type: node.type,
          occ,
          capacity: node.capacity,
          pct,
          description: facility?.description,
        };
      })
      .sort((a, b) => b.occ - a.occ);
  }, [venue.nodes, venue.facilities, snapshot?.nodeOccupancy]);

  const selectedZone = useMemo(
    () => zoneRows.find((z) => z.id === selectedNodeId) ?? null,
    [zoneRows, selectedNodeId],
  );

  return (
    <div className="experience-layout">
      <section className="kpi-grid" aria-label="Organizer metrics">
        <div className="kpi-card">
          <span className="kpi-label">
            {mode === 'live' ? 'Live Sharing Attendees' : 'Simulated Attendees'}
          </span>
          <span className="kpi-value tabular">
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
          <span className="kpi-value tabular">{crowdedZonesCount}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">
            {mode === 'live' ? 'Telemetry Privacy' : 'Simulation Status'}
          </span>
          <span className="kpi-value mono tabular">
            {mode === 'live'
              ? 'Aggregated Only'
              : `Tick #${snapshot?.tick ?? 0} · ${running ? 'Running' : 'Paused'}`}
          </span>
        </div>
      </section>

      {!auth.authenticated ? (
        <section className="controls-bar auth-bar" aria-label="Organizer authentication">
          <div className="auth-prompt">
            <strong>Organizer Controls Locked</strong>
            <span className="muted">
              {auth.checking
                ? 'Verifying organizer session...'
                : 'Sign in with the server organizer access key to control mode or simulation.'}
            </span>
          </div>

          <form
            className="auth-form"
            onSubmit={(e) => {
              e.preventDefault();
              void auth.login(accessKeyInput).then((ok) => {
                if (ok) setAccessKeyInput('');
              });
            }}
          >
            <input
              type="password"
              className="auth-input"
              placeholder="Organizer access key"
              aria-label="Organizer access key"
              value={accessKeyInput}
              onChange={(e) => setAccessKeyInput(e.target.value)}
              disabled={auth.submitting || auth.checking}
              required
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={auth.submitting || auth.checking || !accessKeyInput.trim()}
            >
              {auth.submitting ? 'Signing In...' : 'Sign In'}
            </button>
          </form>

          {auth.error && (
            <span className="auth-error" role="alert">
              {auth.error}
            </span>
          )}
        </section>
      ) : mode === 'simulation' ? (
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
              Population <strong className="tabular">{pendingPop}</strong>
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
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Venue Crowd Map</h2>
              <span className="panel-subtitle">
                {venue.bounds.widthMeters}m × {venue.bounds.heightMeters}m grounds · Click any zone to inspect
              </span>
            </div>
            <span className="panel-meta mono tabular">
              {mode === 'live' ? 'LIVE AGGREGATE' : `TICK ${snapshot?.tick ?? 0}`}
            </span>
          </div>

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
            <div className="card-header-row">
              <h3>Selected Zone</h3>
              {selectedZone && (
                <span className="zone-type-tag">{selectedZone.type}</span>
              )}
            </div>
            {selectedZone ? (
              <div className="inspector-details">
                <div className="inspector-title">{selectedZone.name}</div>
                <div className="inspector-stat tabular">
                  <span>
                    {mode === 'live' ? 'Live' : 'Simulated'} Occupancy:{' '}
                    <strong>{selectedZone.occ}</strong> / {selectedZone.capacity}
                  </span>
                  <span className="mono">{selectedZone.pct}%</span>
                </div>
                {selectedZone.description && (
                  <p className="inspector-desc">{selectedZone.description}</p>
                )}
              </div>
            ) : (
              <p className="muted">Click any node on the map to inspect zone occupancy.</p>
            )}
          </div>

          <div className="inspector-card table-card">
            <div className="card-header-row">
              <h3>Zone Occupancy</h3>
              <span className="muted tabular">{zoneRows.length} zones</span>
            </div>
            <div className="table-scroll">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Zone</th>
                    <th className="num">Occ / Cap</th>
                    <th className="num">Load</th>
                  </tr>
                </thead>
                <tbody>
                  {zoneRows.map((row) => (
                    <tr
                      key={row.id}
                      className={row.id === selectedNodeId ? 'selected' : ''}
                      onClick={() => setSelectedNodeId(row.id)}
                    >
                      <td>
                        <span className="table-zone-name">{row.name}</span>
                      </td>
                      <td className="num mono tabular">
                        {row.occ}/{row.capacity}
                      </td>
                      <td className="num mono tabular">{row.pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="inspector-card">
            <div className="card-header-row">
              <h3>Active Congestion Alerts</h3>
              <span className="alert-count tabular">{snapshot?.activeAlerts.length ?? 0}</span>
            </div>
            {snapshot && snapshot.activeAlerts.length > 0 ? (
              <ul className="alert-list">
                {snapshot.activeAlerts.slice(0, 4).map((alert) => (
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
