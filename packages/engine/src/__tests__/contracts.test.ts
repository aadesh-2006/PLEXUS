import { describe, expect, it } from 'vitest';
import { WINTER_FESTIVAL_VENUE } from '../index.js';

describe('WINTER_FESTIVAL_VENUE fixture', () => {
  it('has valid node references for all edges', () => {
    const nodeIds = new Set(WINTER_FESTIVAL_VENUE.nodes.map((n) => n.id));
    expect(nodeIds.size).toBe(WINTER_FESTIVAL_VENUE.nodes.length);

    for (const edge of WINTER_FESTIVAL_VENUE.edges) {
      expect(nodeIds.has(edge.fromNodeId)).toBe(true);
      expect(nodeIds.has(edge.toNodeId)).toBe(true);
      expect(edge.distanceMeters).toBeGreaterThan(0);
      expect(edge.widthMeters).toBeGreaterThan(0);
    }
  });

  it('has valid node references for all facilities and includes required categories', () => {
    const nodeIds = new Set(WINTER_FESTIVAL_VENUE.nodes.map((n) => n.id));
    const categories = new Set(WINTER_FESTIVAL_VENUE.facilities.map((f) => f.category));

    for (const facility of WINTER_FESTIVAL_VENUE.facilities) {
      expect(nodeIds.has(facility.nodeId)).toBe(true);
    }

    expect(categories.has('entrance')).toBe(true);
    expect(categories.has('exit')).toBe(true);
    expect(categories.has('stage')).toBe(true);
    expect(categories.has('food')).toBe(true);
    expect(categories.has('washroom')).toBe(true);
    expect(categories.has('medical')).toBe(true);
  });

  it('forms a connected graph across all venue nodes', () => {
    const adjacency = new Map<string, string[]>();
    for (const node of WINTER_FESTIVAL_VENUE.nodes) {
      adjacency.set(node.id, []);
    }
    for (const edge of WINTER_FESTIVAL_VENUE.edges) {
      adjacency.get(edge.fromNodeId)?.push(edge.toNodeId);
      if (edge.bidirectional) {
        adjacency.get(edge.toNodeId)?.push(edge.fromNodeId);
      }
    }

    const visited = new Set<string>();
    const startId = WINTER_FESTIVAL_VENUE.nodes[0]?.id;
    expect(startId).toBeDefined();

    const queue = [startId!];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);
      for (const neighbor of adjacency.get(current) ?? []) {
        if (!visited.has(neighbor)) {
          queue.push(neighbor);
        }
      }
    }

    expect(visited.size).toBe(WINTER_FESTIVAL_VENUE.nodes.length);
  });
});
