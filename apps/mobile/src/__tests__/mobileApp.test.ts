import { describe, expect, it } from 'vitest';
import { WINTER_FESTIVAL_VENUE } from '@plexus/engine';
import { MOBILE_TABS } from '../App';

describe('PLEXUS mobile attendee shell', () => {
  it('defines the four required mobile navigation tabs', () => {
    expect(MOBILE_TABS.map((t) => t.id)).toEqual([
      'map',
      'facilities',
      'sharing',
      'connect',
    ]);
  });

  it('connects to the shared WINTER_FESTIVAL_VENUE fixture', () => {
    expect(WINTER_FESTIVAL_VENUE.id).toBe('frostlight-winter-2026');
    expect(WINTER_FESTIVAL_VENUE.facilities.length).toBeGreaterThan(0);
  });
});
