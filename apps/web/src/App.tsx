import { useSimulationStream } from '@plexus/client-core';
import { WINTER_FESTIVAL_VENUE } from '@plexus/engine';
import { OrganizerView } from './components/OrganizerView';
import { useOrganizerAuth } from './hooks/useOrganizerAuth';

const ATTENDEE_URL =
  (import.meta.env.VITE_ATTENDEE_URL as string | undefined) ?? 'http://127.0.0.1:5174';

export function App() {
  const auth = useOrganizerAuth();
  const stream = useSimulationStream({
    authToken: auth.token,
    onUnauthorized: auth.handleUnauthorized,
  });

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            PX
          </div>
          <div>
            <h1 className="brand-title">PLEXUS Organizer</h1>
            <p className="brand-subtitle">{WINTER_FESTIVAL_VENUE.name} · Command Centre</p>
          </div>
        </div>

        <div className="topbar-right">
          <span className={`conn-indicator status-${stream.connectionStatus}`}>
            <span className="conn-dot" />
            {stream.connectionStatus === 'connected'
              ? 'Stream Connected'
              : stream.connectionStatus === 'connecting'
                ? 'Connecting...'
                : 'Reconnecting...'}
          </span>

          {auth.authenticated && (
            <div className="mode-nav" role="group" aria-label="Data source switcher">
              <button
                type="button"
                className={`mode-button ${stream.mode === 'simulation' ? 'active' : ''}`}
                onClick={() => void stream.setMode('simulation')}
                aria-pressed={stream.mode === 'simulation'}
              >
                Simulation
              </button>
              <button
                type="button"
                className={`mode-button ${stream.mode === 'live' ? 'active' : ''}`}
                onClick={() => void stream.setMode('live')}
                aria-pressed={stream.mode === 'live'}
              >
                Live
              </button>
            </div>
          )}

          {auth.authenticated && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void auth.logout()}
            >
              Sign Out
            </button>
          )}

          <a
            className="attendee-link"
            href={ATTENDEE_URL}
            target="_blank"
            rel="noreferrer"
          >
            Attendee App ↗
          </a>
        </div>
      </header>

      <main className="main-content">
        <div
          className={`source-banner mode-${stream.mode}`}
          role="status"
          aria-label="Active data source"
        >
          <span className="source-badge">
            {stream.mode === 'live' ? 'LIVE' : 'SIMULATION'}
          </span>
          <span>
            {stream.mode === 'live'
              ? 'Real attendee location data (opt-in)'
              : 'Synthetic attendee data for demonstration'}
          </span>
        </div>

        {stream.error && (
          <div className="error-banner" role="alert">
            {stream.error}
          </div>
        )}

        <OrganizerView venue={WINTER_FESTIVAL_VENUE} stream={stream} auth={auth} />
      </main>
    </div>
  );
}
