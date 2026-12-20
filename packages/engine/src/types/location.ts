export type LocationSource = 'live' | 'simulation';

export type OperatingMode = 'live' | 'simulation';

export interface AttendeeLocationUpdate {
  attendeeId: string;
  eventId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  timestamp: string;
  heading?: number;
  speedMps?: number;
  source: LocationSource;
}

export interface ProjectedAttendeeLocation {
  attendeeId: string;
  eventId: string;
  x: number;
  y: number;
  insideVenueBounds: boolean;
  geoConfigured: boolean;
  accuracyMeters: number;
  timestamp: string;
  heading?: number;
  speedMps?: number;
  source: LocationSource;
}
