import type { GeoOrigin, VenueGraph } from '../types/venue.js';

const DEFAULT_GEO_ORIGIN: GeoOrigin = {
  latitude: 45.4215,
  longitude: -75.6972,
};

const METERS_PER_DEGREE_LAT = 111132.92;

function metersPerDegreeLng(originLatDeg: number): number {
  return 111412.84 * Math.cos((originLatDeg * Math.PI) / 180);
}

/**
 * Projects WGS84 latitude/longitude into local venue coordinates (meters).
 * Origin (0, 0) corresponds to the top-left of the venue bounds.
 */
export function projectLatLngToVenue(
  venue: VenueGraph,
  latitude: number,
  longitude: number,
): { x: number; y: number; insideVenueBounds: boolean } {
  const origin = venue.geoOrigin ?? DEFAULT_GEO_ORIGIN;
  const x = (longitude - origin.longitude) * metersPerDegreeLng(origin.latitude);
  const y = (origin.latitude - latitude) * METERS_PER_DEGREE_LAT;

  const insideVenueBounds =
    x >= 0 &&
    x <= venue.bounds.widthMeters &&
    y >= 0 &&
    y <= venue.bounds.heightMeters;

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    insideVenueBounds,
  };
}

/**
 * Inverse projection from local venue coordinates (meters) to WGS84 latitude/longitude.
 */
export function projectVenueToLatLng(
  venue: VenueGraph,
  x: number,
  y: number,
): { latitude: number; longitude: number } {
  const origin = venue.geoOrigin ?? DEFAULT_GEO_ORIGIN;
  const latitude = origin.latitude - y / METERS_PER_DEGREE_LAT;
  const longitude = origin.longitude + x / metersPerDegreeLng(origin.latitude);

  return {
    latitude: Number(latitude.toFixed(7)),
    longitude: Number(longitude.toFixed(7)),
  };
}
