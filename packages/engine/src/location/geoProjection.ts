import type { GeoOrigin, VenueGraph } from '../types/venue.js';

const METERS_PER_DEGREE_LAT = 111132.92;

function metersPerDegreeLng(originLatDeg: number): number {
  return 111412.84 * Math.cos((originLatDeg * Math.PI) / 180);
}

export type GeoOriginValidationResult =
  | { valid: true; value: GeoOrigin }
  | { valid: false; error: string };

export function validateGeoOrigin(origin: unknown): GeoOriginValidationResult {
  if (!origin || typeof origin !== 'object') {
    return { valid: false, error: 'geoOrigin must be an object with latitude and longitude.' };
  }

  const record = origin as Record<string, unknown>;
  const { latitude, longitude } = record;

  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    return { valid: false, error: 'geoOrigin.latitude must be between -90 and 90.' };
  }

  if (
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { valid: false, error: 'geoOrigin.longitude must be between -180 and 180.' };
  }

  return { valid: true, value: { latitude, longitude } };
}

/**
 * Projects WGS84 latitude/longitude into local venue coordinates (meters)
 * using the venue's configured geoOrigin. If no valid geoOrigin is configured,
 * returns geoConfigured: false and insideVenueBounds: false.
 */
export function projectLatLngToVenue(
  venue: VenueGraph,
  latitude: number,
  longitude: number,
): { x: number; y: number; insideVenueBounds: boolean; geoConfigured: boolean } {
  const originCheck = validateGeoOrigin(venue.geoOrigin);
  if (!originCheck.valid) {
    return {
      x: 0,
      y: 0,
      insideVenueBounds: false,
      geoConfigured: false,
    };
  }

  const origin = originCheck.value;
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
    geoConfigured: true,
  };
}

/**
 * Inverse projection from local venue coordinates (meters) to WGS84 latitude/longitude.
 * Requires a valid geoOrigin on the venue.
 */
export function projectVenueToLatLng(
  venue: VenueGraph,
  x: number,
  y: number,
): { latitude: number; longitude: number } {
  const originCheck = validateGeoOrigin(venue.geoOrigin);
  if (!originCheck.valid) {
    throw new Error(`Venue "${venue.id}" does not have a valid geoOrigin configured.`);
  }

  const origin = originCheck.value;
  const latitude = origin.latitude - y / METERS_PER_DEGREE_LAT;
  const longitude = origin.longitude + x / metersPerDegreeLng(origin.latitude);

  return {
    latitude: Number(latitude.toFixed(7)),
    longitude: Number(longitude.toFixed(7)),
  };
}
