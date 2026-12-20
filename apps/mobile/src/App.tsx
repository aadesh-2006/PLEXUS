import { useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  createBrowserLocationProvider,
  resolveNetworkConfig,
  useLiveLocationSharing,
  useSimulationStream,
  VenueMap,
} from '@plexus/client-core';
import { WINTER_FESTIVAL_VENUE, type FacilityCategory } from '@plexus/engine';
import { createCapacitorLocationProvider } from './adapters/capacitorLocationProvider';

export type MobileTab = 'map' | 'facilities' | 'sharing' | 'connect';

export const MOBILE_TABS: Array<{ id: MobileTab; label: string }> = [
  { id: 'map', label: 'Venue Map' },
  { id: 'facilities', label: 'Facilities' },
  { id: 'sharing', label: 'Sharing' },
  { id: 'connect', label: 'Connect' },
];

const FILTER_OPTIONS: Array<{ label: string; value: 'all' | FacilityCategory }> = [
  { label: 'All', value: 'all' },
  { label: 'Stages', value: 'stage' },
  { label: 'Food', value: 'food' },
  { label: 'Washrooms', value: 'washroom' },
  { label: 'Medical', value: 'medical' },
];

export function App() {
  const [activeTab, setActiveTab] = useState<MobileTab>('map');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('stage-aurora');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FacilityCategory>('all');

  const isNative = useMemo(() => Capacitor.isNativePlatform(), []);

  const network = useMemo(
    () =>
      resolveNetworkConfig({
        isNative,
        isProduction: import.meta.env.PROD,
        apiBaseUrl: import.meta.env.VITE_API_BASE_URL as string | undefined,
        wsUrl: import.meta.env.VITE_WS_URL as string | undefined,
      }),
    [isNative],
  );

  const locationProvider = useMemo(
    () => (isNative ? createCapacitorLocationProvider() : createBrowserLocationProvider()),
    [isNative],
  );

  const stream = useSimulationStream(
    network.ok
      ? { apiBaseUrl: network.apiBaseUrl, wsUrl: network.wsUrl }
      : { apiBaseUrl: '', wsUrl: '', configError: network.error },
  );

  const liveLocation = useLiveLocationSharing(WINTER_FESTIVAL_VENUE.id, {
    apiBaseUrl: network.ok ? network.apiBaseUrl : '',
    locationProvider,
  });

  const filteredFacilities = useMemo(() => {
    if (categoryFilter === 'all') return WINTER_FESTIVAL_VENUE.facilities;
    return WINTER_FESTIVAL_VENUE.facilities.filter((f) => f.category === categoryFilter);
  }, [categoryFilter]);

  const selectedFacility = useMemo(
    () =>
      WINTER_FESTIVAL_VENUE.facilities.find(
        (f) => f.nodeId === selectedNodeId || f.id === selectedNodeId,
      ) ?? null,
    [selectedNodeId],
  );

  const selectedNode = useMemo(
    () =>
      WINTER_FESTIVAL_VENUE.nodes.find(
        (n) => n.id === (selectedFacility?.nodeId ?? selectedNodeId),
      ) ?? null,
    [selectedFacility, selectedNodeId],
  );

  const activeNodeId = selectedFacility?.nodeId ?? selectedNode?.id ?? null;
  const activeNodeOcc = activeNodeId ? (stream.snapshot?.nodeOccupancy?.[activeNodeId] ?? 0) : 0;
  const isSharingActive =
    liveLocation.status === 'sharing' || liveLocation.status === 'requesting';

  return (
    <div className="mobile-shell">
      <header className="mobile-header">
        <div className="mobile-brand">
          <span className="brand-mark" aria-hidden="true">
            PX
          </span>
          <div>
            <h1 className="brand-title">PLEXUS</h1>
            <p className="brand-subtitle">{WINTER_FESTIVAL_VENUE.name}</p>
          </div>
        </div>

        <div className="header-badges">
          <span className={`mode-chip mode-${stream.mode}`}>
            {stream.mode === 'live' ? 'LIVE' : 'SIM'}
          </span>
          <span
            className={`conn-dot-badge status-${stream.connectionStatus}`}
            title={`Stream: ${stream.connectionStatus}`}
            aria-label={`Stream ${stream.connectionStatus}`}
          />
        </div>
      </header>

      <main className="mobile-main">
        <div
          className={`mobile-source-banner mode-${stream.mode}`}
          role="status"
          aria-label="Active data source"
        >
          {stream.mode === 'live'
            ? 'LIVE MODE — Opt-in real browser location'
            : 'SIMULATION MODE — Synthetic crowd data (not real attendees)'}
        </div>

        {stream.error && (
          <div className="mobile-alert" role="alert">
            {stream.error}
          </div>
        )}

        {!stream.snapshot && !stream.error && (
          <div className="mobile-loading" role="status">
            Connecting to venue stream...
          </div>
        )}

        {activeTab === 'map' && (
          <section className="tab-section" aria-label="Venue map">
            <div className="status-strip">
              <span className={`congestion-pill level-${stream.snapshot?.overallCongestion ?? 'low'}`}>
                Crowd: {(stream.snapshot?.overallCongestion ?? 'low').toUpperCase()}
              </span>
              <span className="strip-meta">
                {stream.mode === 'live' ? 'Live Aggregated Feed' : 'Simulated Crowd'}
              </span>
            </div>

            <div className="mobile-map-card">
              <VenueMap
                venue={WINTER_FESTIVAL_VENUE}
                snapshot={stream.snapshot}
                selectedNodeId={activeNodeId}
                onSelectNode={setSelectedNodeId}
                showHeatmap
                showAgents={stream.mode === 'simulation'}
                selfLocation={liveLocation.selfLocation}
              />
            </div>

            {selectedNode && (
              <div className="mobile-card">
                <div className="card-row">
                  <strong>{selectedFacility?.name ?? selectedNode.name}</strong>
                  <span className="occ-badge">{activeNodeOcc} nearby</span>
                </div>
                {selectedFacility?.description && (
                  <p className="card-desc">{selectedFacility.description}</p>
                )}
              </div>
            )}
          </section>
        )}

        {activeTab === 'facilities' && (
          <section className="tab-section" aria-label="Facilities">
            <div className="filter-row" role="group" aria-label="Filter facilities">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`filter-chip ${categoryFilter === opt.value ? 'active' : ''}`}
                  onClick={() => setCategoryFilter(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <ul className="facility-cards">
              {filteredFacilities.map((fac) => {
                const occ = stream.snapshot?.nodeOccupancy?.[fac.nodeId] ?? 0;
                const isSelected = fac.nodeId === activeNodeId;
                return (
                  <li key={fac.id}>
                    <button
                      type="button"
                      className={`facility-card ${isSelected ? 'selected' : ''}`}
                      onClick={() => {
                        setSelectedNodeId(fac.nodeId);
                        setActiveTab('map');
                      }}
                    >
                      <div>
                        <strong>{fac.name}</strong>
                        <span className="facility-cat">{fac.category}</span>
                      </div>
                      <span className="occ-badge">{occ} nearby</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {activeTab === 'sharing' && (
          <section className="tab-section" aria-label="Location sharing">
            <div className="mobile-card">
              <div className="card-row">
                <h2>Foreground Location Sharing</h2>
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

              <p className="card-desc">
                Sharing is active only while the app is open in the foreground. Your precise
                location is never exposed to organizers or unrelated attendees. Device GPS may be
                unreliable indoors.
              </p>

              <div className="sharing-buttons">
                {!isSharingActive ? (
                  <button
                    type="button"
                    className="btn-mobile btn-primary"
                    disabled={!network.ok}
                    onClick={() => void liveLocation.startSharing()}
                  >
                    Share My Location
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-mobile btn-danger"
                    onClick={() => void liveLocation.stopSharing()}
                  >
                    Stop Sharing
                  </button>
                )}
              </div>

              {liveLocation.selfLocation && (
                <p className="card-meta">
                  Accuracy: <strong>±{Math.round(liveLocation.selfLocation.accuracyMeters)} m</strong>{' '}
                  · Bounds:{' '}
                  <strong>
                    {!liveLocation.selfLocation.geoConfigured
                      ? 'Not Configured'
                      : liveLocation.selfLocation.insideVenueBounds
                        ? 'Inside Venue'
                        : 'Outside (Remote)'}
                  </strong>
                </p>
              )}

              {liveLocation.errorMessage && (
                <p className="sharing-error" role="status">
                  {liveLocation.errorMessage}
                </p>
              )}
            </div>

            <div className="mobile-card">
              <h3>Data Source Mode</h3>
              <p className="card-desc">
                Switch between synthetic Simulation mode and real Live telemetry.
              </p>
              <div className="mode-toggle-row">
                <button
                  type="button"
                  className={`btn-mobile ${stream.mode === 'simulation' ? 'btn-primary' : 'btn-secondary'}`}
                  disabled={!network.ok}
                  onClick={() => void stream.setMode('simulation')}
                >
                  Simulation
                </button>
                <button
                  type="button"
                  className={`btn-mobile ${stream.mode === 'live' ? 'btn-primary' : 'btn-secondary'}`}
                  disabled={!network.ok}
                  onClick={() => void stream.setMode('live')}
                >
                  Live
                </button>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'connect' && (
          <section className="tab-section" aria-label="Crowd Connect">
            <div className="mobile-card dashed-card">
              <div className="card-row">
                <h2>Crowd Connect</h2>
                <span className="coming-soon-badge">Coming Soon</span>
              </div>
              <p className="card-desc">
                Opt-in friend location sharing and group meetup pins will be introduced in a later
                milestone.
              </p>
              <p className="card-desc">
                Event QR code joining and crowd-aware walking navigation are also queued for
                upcoming mobile milestones.
              </p>
            </div>
          </section>
        )}
      </main>

      <nav className="bottom-nav" aria-label="Attendee navigation">
        {MOBILE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`bottom-nav-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
            aria-current={activeTab === tab.id ? 'page' : undefined}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
