import type { AttendeeLocationUpdate, LocationSource } from '../types/location.js';

export interface LocationValidationOptions {
  expectedEventId?: string;
  expectedSource?: LocationSource;
  maxAccuracyMeters?: number;
  maxAgeMs?: number;
  maxFutureMs?: number;
  nowMs?: number;
}

export type LocationValidationResult =
  | { valid: true; value: AttendeeLocationUpdate }
  | { valid: false; errors: string[] };

const DEFAULT_MAX_ACCURACY_METERS = 500;
const DEFAULT_MAX_AGE_MS = 5 * 60 * 1000;
const DEFAULT_MAX_FUTURE_MS = 60 * 1000;

export function validateLocationUpdate(
  input: unknown,
  options: LocationValidationOptions = {},
): LocationValidationResult {
  const errors: string[] = [];

  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['Location update must be an object.'] };
  }

  const record = input as Record<string, unknown>;

  const attendeeId = typeof record.attendeeId === 'string' ? record.attendeeId.trim() : '';
  if (!attendeeId) {
    errors.push('attendeeId must be a non-empty string.');
  }

  const eventId = typeof record.eventId === 'string' ? record.eventId.trim() : '';
  if (!eventId) {
    errors.push('eventId must be a non-empty string.');
  } else if (options.expectedEventId && eventId !== options.expectedEventId) {
    errors.push(`eventId must match "${options.expectedEventId}".`);
  }

  const latitude = record.latitude;
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    errors.push('latitude must be a finite number between -90 and 90.');
  }

  const longitude = record.longitude;
  if (
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    errors.push('longitude must be a finite number between -180 and 180.');
  }

  const maxAccuracy = options.maxAccuracyMeters ?? DEFAULT_MAX_ACCURACY_METERS;
  const accuracyMeters = record.accuracyMeters;
  if (
    typeof accuracyMeters !== 'number' ||
    !Number.isFinite(accuracyMeters) ||
    accuracyMeters <= 0 ||
    accuracyMeters > maxAccuracy
  ) {
    errors.push(`accuracyMeters must be a finite number in (0, ${maxAccuracy}].`);
  }

  const timestamp = record.timestamp;
  if (typeof timestamp !== 'string' || timestamp.trim() === '') {
    errors.push('timestamp must be a non-empty ISO timestamp string.');
  } else {
    const parsedMs = Date.parse(timestamp);
    if (Number.isNaN(parsedMs)) {
      errors.push('timestamp must be a valid ISO 8601 date string.');
    } else {
      const nowMs = options.nowMs ?? Date.now();
      const maxAgeMs = options.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
      const maxFutureMs = options.maxFutureMs ?? DEFAULT_MAX_FUTURE_MS;
      if (nowMs - parsedMs > maxAgeMs) {
        errors.push('timestamp is too old.');
      }
      if (parsedMs - nowMs > maxFutureMs) {
        errors.push('timestamp cannot be far in the future.');
      }
    }
  }

  const source = record.source;
  if (source !== 'live' && source !== 'simulation') {
    errors.push('source must be "live" or "simulation".');
  } else if (options.expectedSource && source !== options.expectedSource) {
    errors.push(`source must be "${options.expectedSource}".`);
  }

  let heading: number | undefined;
  if (record.heading !== undefined && record.heading !== null) {
    if (
      typeof record.heading !== 'number' ||
      !Number.isFinite(record.heading) ||
      record.heading < 0 ||
      record.heading > 360
    ) {
      errors.push('heading must be a finite number between 0 and 360.');
    } else {
      heading = record.heading;
    }
  }

  let speedMps: number | undefined;
  if (record.speedMps !== undefined && record.speedMps !== null) {
    if (
      typeof record.speedMps !== 'number' ||
      !Number.isFinite(record.speedMps) ||
      record.speedMps < 0 ||
      record.speedMps > 50
    ) {
      errors.push('speedMps must be a finite number between 0 and 50.');
    } else {
      speedMps = record.speedMps;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    value: {
      attendeeId,
      eventId,
      latitude: latitude as number,
      longitude: longitude as number,
      accuracyMeters: accuracyMeters as number,
      timestamp: (timestamp as string).trim(),
      source: source as LocationSource,
      ...(heading !== undefined ? { heading } : {}),
      ...(speedMps !== undefined ? { speedMps } : {}),
    },
  };
}
