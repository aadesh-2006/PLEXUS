import { useState } from 'react';
import { WINTER_FESTIVAL_VENUE } from '@plexus/engine';
import { getVenueSummary } from './venueSummary';

type ExperienceMode = 'organizer' | 'attendee';

const ORGANIZER_MODULES = [
  {
    title: 'Crowd Monitoring',
    description: 'Live agent distribution, gate throughput, and zone occupancy telemetry.',
  },
  {
    title: 'Density Heatmaps',
    description: 'Spatial crowd density grid overlays across stages, plazas, and corridors.',
  },
  {
    title: 'Congestion Alerts',
    description: 'Threshold-based bottleneck detection and operational warning feed.',
  },
  {
    title: 'Incident Simulation & Analytics',
    description: 'Path closures, crowd surge scenarios, and AWS-backed scenario snapshots.',
  },
];

const ATTENDEE_MODULES = [
  {
    title: 'Interactive Venue Map',
    description: 'Explore stages, plazas, gates, and walkways across the event grounds.',
  },
  {
    title: 'Crowd-Aware Navigation',
    description: 'Dynamic graph routing that avoids high-congestion corridors.',
  },
  {
    title: 'Crowd Connect',
    description: 'Opt-in friend location sharing and group meetup coordination.',
  },
  {
    title: 'Facility Discovery',
    description: 'Locate nearby food stalls, heated washrooms, and medical points.',
  },
];

export function App() {
  const [mode, setMode] = useState<ExperienceMode>('organizer');
  const summary = getVenueSummary(WINTER_FESTIVAL_VENUE);
  const modules = mode === 'organizer' ? ORGANIZER_MODULES : ATTENDEE_MODULES;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            PX
          </div>
          <div>
            <h1 className="brand-title">PLEXUS</h1>
            <p className="brand-subtitle">Real-Time Crowd Intelligence &amp; Navigation</p>
          </div>
        </div>

        <nav className="mode-nav" aria-label="Experience switcher">
          <button
            type="button"
            className={`mode-button ${mode === 'organizer' ? 'active' : ''}`}
            onClick={() => setMode('organizer')}
            aria-pressed={mode === 'organizer'}
          >
            Organizer View
          </button>
          <button
            type="button"
            className={`mode-button ${mode === 'attendee' ? 'active' : ''}`}
            onClick={() => setMode('attendee')}
            aria-pressed={mode === 'attendee'}
          >
            Attendee View
          </button>
        </nav>
      </header>

      <main className="main-content">
        <section className="venue-banner" aria-label="Active venue summary">
          <div>
            <span className="venue-label">Phase 0 Fixture · {mode.toUpperCase()} SHELL</span>
            <h2 className="venue-name">{summary.name}</h2>
            <p className="venue-desc">{summary.description}</p>
          </div>

          <div className="venue-stats">
            <div className="stat-chip">
              <span className="stat-value">{summary.nodeCount}</span>
              <span className="stat-label">Nodes</span>
            </div>
            <div className="stat-chip">
              <span className="stat-value">{summary.edgeCount}</span>
              <span className="stat-label">Paths</span>
            </div>
            <div className="stat-chip">
              <span className="stat-value">{summary.facilityCount}</span>
              <span className="stat-label">Facilities</span>
            </div>
          </div>
        </section>

        <section aria-label={`${mode} modules`} className="panel-grid">
          {modules.map((item) => (
            <article key={item.title} className="panel-card">
              <h3>{item.title}</h3>
              <p>{item.description}</p>
              <span className="status-tag">Planned · Phase 0 Placeholder</span>
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
