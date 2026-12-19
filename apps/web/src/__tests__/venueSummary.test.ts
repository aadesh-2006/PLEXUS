import { describe, expect, it } from 'vitest';
import { WINTER_FESTIVAL_VENUE } from '@plexus/engine';
import { getVenueSummary } from '../venueSummary';

describe('getVenueSummary', () => {
  it('summarizes the shared winter festival venue fixture', () => {
    const summary = getVenueSummary(WINTER_FESTIVAL_VENUE);
    expect(summary.id).toBe('frostlight-winter-2026');
    expect(summary.nodeCount).toBe(WINTER_FESTIVAL_VENUE.nodes.length);
    expect(summary.edgeCount).toBe(WINTER_FESTIVAL_VENUE.edges.length);
    expect(summary.facilityCount).toBe(WINTER_FESTIVAL_VENUE.facilities.length);
  });
});
