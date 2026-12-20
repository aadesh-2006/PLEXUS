import { useState } from 'react';
import { WINTER_FESTIVAL_VENUE } from '@plexus/engine';
import { AttendeeView } from './components/AttendeeView';
import { OrganizerView } from './components/OrganizerView';
import { useLiveLocationSharing } from './hooks/useLiveLocationSharing';
import { useSimulationStream } from './hooks/useSimulationStream';

type ExperienceMode = 'organizer' | 'attendee';

export function App() {
  const [experience, setExperience] = useState<ExperienceMode>('organizer');
  const stream = useSimulationStream();
  const liveLocation = useLiveLocationSharing(WINTER_FESTIVAL_VENUE.id);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            PX
          </div>
          <div>
            <h1 className="brand-title">PLEXUS</h1>
            <p className="brand-subtitle">{WINTER_FESTIVAL_VENUE.name}</p>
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

          <nav className="mode-nav" aria-label="Experience switcher">
            <button
              type="button"
              className={`mode-button ${experience === 'organizer' ? 'active' : ''}`}
              onClick={() => setExperience('organizer')}
              aria-pressed={experience === 'organizer'}
            >
              Organizer
            </button>
            <button
              type="button"
              className={`mode-button ${experience === 'attendee' ? 'active' : ''}`}
              onClick={() => setExperience('attendee')}
              aria-pressed={experience === 'attendee'}
            >
              Attendee
            </button>
          </nav>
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
              ? 'LIVE — Real attendee location data'
              : 'SIMULATION — Synthetic attendee data'}
          </span>
        </div>

        {stream.error && (
          <div className="error-banner" role="alert">
            {stream.error}
          </div>
        )}

        {experience === 'organizer' ? (
          <OrganizerView venue={WINTER_FESTIVAL_VENUE} stream={stream} />
        ) : (
          <AttendeeView
            venue={WINTER_FESTIVAL_VENUE}
            stream={stream}
            liveLocation={liveLocation}
          />
        )}
      </main>
    </div>
  );
}
