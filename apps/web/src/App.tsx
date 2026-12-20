import { useState } from 'react';
import { WINTER_FESTIVAL_VENUE } from '@plexus/engine';
import { AttendeeView } from './components/AttendeeView';
import { OrganizerView } from './components/OrganizerView';
import { useSimulationStream } from './hooks/useSimulationStream';

type ExperienceMode = 'organizer' | 'attendee';

export function App() {
  const [mode, setMode] = useState<ExperienceMode>('organizer');
  const stream = useSimulationStream();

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
              ? 'Live Stream'
              : stream.connectionStatus === 'connecting'
                ? 'Connecting...'
                : 'Reconnecting...'}
          </span>

          <nav className="mode-nav" aria-label="Experience switcher">
            <button
              type="button"
              className={`mode-button ${mode === 'organizer' ? 'active' : ''}`}
              onClick={() => setMode('organizer')}
              aria-pressed={mode === 'organizer'}
            >
              Organizer
            </button>
            <button
              type="button"
              className={`mode-button ${mode === 'attendee' ? 'active' : ''}`}
              onClick={() => setMode('attendee')}
              aria-pressed={mode === 'attendee'}
            >
              Attendee
            </button>
          </nav>
        </div>
      </header>

      <main className="main-content">
        {stream.error && (
          <div className="error-banner" role="alert">
            {stream.error}
          </div>
        )}

        {mode === 'organizer' ? (
          <OrganizerView venue={WINTER_FESTIVAL_VENUE} stream={stream} />
        ) : (
          <AttendeeView venue={WINTER_FESTIVAL_VENUE} stream={stream} />
        )}
      </main>
    </div>
  );
}
