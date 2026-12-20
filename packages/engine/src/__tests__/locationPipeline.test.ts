import { describe, expect, it } from 'vitest';
import {
  CrowdIntelligenceEngine,
  projectLatLngToVenue,
  projectVenueToLatLng,
  validateGeoOrigin,
  validateLocationUpdate,
  WINTER_FESTIVAL_VENUE,
  type VenueGraph,
} from '../index.js';

describe('validateLocationUpdate', () => {
  const nowIso = new Date().toISOString();

  it('accepts valid live and simulation location updates', () => {
    const res = validateLocationUpdate({
      attendeeId: 'att_123',
      eventId: WINTER_FESTIVAL_VENUE.id,
      latitude: 45.421,
      longitude: -75.696,
      accuracyMeters: 12,
      timestamp: nowIso,
      heading: 90,
      speedMps: 1.4,
      source: 'live',
    });

    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.value.source).toBe('live');
      expect(res.value.accuracyMeters).toBe(12);
    }
  });

  it('rejects invalid coordinates, malformed timestamps, and unreasonable accuracy', () => {
    const res = validateLocationUpdate({
      attendeeId: '',
      eventId: WINTER_FESTIVAL_VENUE.id,
      latitude: 95,
      longitude: -181,
      accuracyMeters: 5000,
      timestamp: 'not-a-date',
      heading: 400,
      speedMps: -2,
      source: 'unknown',
    });

    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.errors.length).toBeGreaterThanOrEqual(6);
    }
  });
});

describe('geoProjection', () => {
  it('round-trips venue coordinates to lat/lng and back', () => {
    const coords = projectVenueToLatLng(WINTER_FESTIVAL_VENUE, 200, 150);
    const projected = projectLatLngToVenue(
      WINTER_FESTIVAL_VENUE,
      coords.latitude,
      coords.longitude,
    );

    expect(projected.insideVenueBounds).toBe(true);
    expect(Math.abs(projected.x - 200)).toBeLessThan(0.1);
    expect(Math.abs(projected.y - 150)).toBeLessThan(0.1);
  });

  it('marks coordinates far from the venue as outsideVenueBounds', () => {
    const projected = projectLatLngToVenue(WINTER_FESTIVAL_VENUE, 19.076, 72.8777);
    expect(projected.geoConfigured).toBe(true);
    expect(projected.insideVenueBounds).toBe(false);
  });

  it('produces different projections for different configured venue origins', () => {
    const londonVenue: VenueGraph = {
      ...WINTER_FESTIVAL_VENUE,
      id: 'london-venue',
      geoOrigin: { latitude: 51.5074, longitude: -0.1278 },
    };

    const testLat = 51.5065;
    const testLng = -0.126;

    const projLondon = projectLatLngToVenue(londonVenue, testLat, testLng);
    const projWinter = projectLatLngToVenue(WINTER_FESTIVAL_VENUE, testLat, testLng);

    expect(projLondon.geoConfigured).toBe(true);
    expect(projLondon.insideVenueBounds).toBe(true);
    expect(projWinter.geoConfigured).toBe(true);
    expect(projWinter.insideVenueBounds).toBe(false);
    expect(projLondon.x).not.toBe(projWinter.x);
  });

  it('handles missing geoOrigin explicitly without falling back to Ottawa', () => {
    const unconfiguredVenue: VenueGraph = {
      ...WINTER_FESTIVAL_VENUE,
      id: 'no-origin-venue',
      geoOrigin: undefined,
    };

    const proj = projectLatLngToVenue(unconfiguredVenue, 45.4215, -75.6972);
    expect(proj.geoConfigured).toBe(false);
    expect(proj.insideVenueBounds).toBe(false);
    expect(() => projectVenueToLatLng(unconfiguredVenue, 100, 100)).toThrow();
    expect(validateGeoOrigin({ latitude: 95, longitude: 0 }).valid).toBe(false);
  });
});

describe('CrowdIntelligenceEngine source separation & privacy', () => {
  it('keeps live and simulation sources isolated and hides individual live coordinates', () => {
    const engine = new CrowdIntelligenceEngine(WINTER_FESTIVAL_VENUE);
    const nowIso = new Date().toISOString();
    const insideCoords = projectVenueToLatLng(WINTER_FESTIVAL_VENUE, 70, 110);

    engine.ingest({
      attendeeId: 'att_live_1',
      eventId: WINTER_FESTIVAL_VENUE.id,
      latitude: insideCoords.latitude,
      longitude: insideCoords.longitude,
      accuracyMeters: 8,
      timestamp: nowIso,
      source: 'live',
    });

    const simCoords = projectVenueToLatLng(WINTER_FESTIVAL_VENUE, 330, 110);
    engine.replaceSimulationBatch([
      {
        attendeeId: 'agent-0001',
        eventId: WINTER_FESTIVAL_VENUE.id,
        latitude: simCoords.latitude,
        longitude: simCoords.longitude,
        accuracyMeters: 4,
        timestamp: nowIso,
        source: 'simulation',
      },
    ]);

    const liveSnap = engine.getSnapshot('live');
    expect(liveSnap.totalAgents).toBe(1);
    expect(liveSnap.agents).toEqual([]); // Privacy: never expose individual live coordinates
    expect(liveSnap.densityCells.reduce((s, c) => s + c.agentCount, 0)).toBe(1);

    const simSnap = engine.getSnapshot('simulation');
    expect(simSnap.totalAgents).toBe(1);
    expect(simSnap.agents.length).toBe(1);
    expect(simSnap.agents[0]?.id).toBe('agent-0001');

    // Stopping live sharing removes only the live attendee
    expect(engine.removeAttendee('att_live_1', 'live')).toBe(true);
    expect(engine.getLiveCount()).toBe(0);
    expect(engine.getSimulationCount()).toBe(1);
  });
});
