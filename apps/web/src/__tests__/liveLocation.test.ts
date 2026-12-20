import { describe, expect, it } from 'vitest';
import { mapGeolocationError } from '../hooks/useLiveLocationSharing';

describe('mapGeolocationError', () => {
  it('maps permission denied (code 1) to denied status', () => {
    const result = mapGeolocationError({ code: 1, message: 'User denied Geolocation' });
    expect(result.status).toBe('denied');
    expect(result.message).toContain('permission was denied');
  });

  it('maps position unavailable (code 2) and timeout (code 3) to error status', () => {
    const unavail = mapGeolocationError({ code: 2, message: 'Position unavailable' });
    expect(unavail.status).toBe('error');

    const timeout = mapGeolocationError({ code: 3, message: 'Timeout' });
    expect(timeout.status).toBe('error');
    expect(timeout.message).toContain('timed out');
  });
});
