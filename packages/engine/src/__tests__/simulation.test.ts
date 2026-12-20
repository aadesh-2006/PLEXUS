import { describe, expect, it } from 'vitest';
import { CrowdSimulation, WINTER_FESTIVAL_VENUE, type VenueGraph } from '../index.js';

describe('CrowdSimulation', () => {
  it('initializes deterministically when given a fixed seed', () => {
    const simA = new CrowdSimulation(WINTER_FESTIVAL_VENUE, {
      population: 120,
      seed: 424242,
    });
    const simB = new CrowdSimulation(WINTER_FESTIVAL_VENUE, {
      population: 120,
      seed: 424242,
    });

    const snapA0 = simA.getSnapshot();
    const snapB0 = simB.getSnapshot();
    expect(snapA0.agents).toEqual(snapB0.agents);
    expect(snapA0.densityCells).toEqual(snapB0.densityCells);

    for (let i = 0; i < 10; i++) {
      simA.step();
      simB.step();
    }

    const snapA10 = simA.getSnapshot();
    const snapB10 = simB.getSnapshot();
    expect(snapA10.tick).toBe(10);
    expect(snapA10.agents).toEqual(snapB10.agents);
    expect(snapA10.nodeOccupancy).toEqual(snapB10.nodeOccupancy);
    expect(snapA10.edgeOccupancy).toEqual(snapB10.edgeOccupancy);
  });

  it('moves agents smoothly without teleporting and assigns valid venue nodes', () => {
    const validNodeIds = new Set(WINTER_FESTIVAL_VENUE.nodes.map((n) => n.id));
    const sim = new CrowdSimulation(WINTER_FESTIVAL_VENUE, {
      population: 150,
      seed: 99,
      tickIntervalMs: 500,
    });

    const initial = sim.getSnapshot();
    const initialById = new Map(initial.agents.map((a) => [a.id, a]));

    const afterOneTick = sim.step();
    let movedCount = 0;

    for (const agent of afterOneTick.agents) {
      expect(validNodeIds.has(agent.currentNodeId)).toBe(true);
      if (agent.targetNodeId !== null) {
        expect(validNodeIds.has(agent.targetNodeId)).toBe(true);
      }

      const prev = initialById.get(agent.id)!;
      const dist = Math.hypot(agent.position.x - prev.position.x, agent.position.y - prev.position.y);
      if (dist > 0.01) {
        movedCount += 1;
      }
      // In 0.5s at <= 2.2 m/s, an agent should not teleport across the venue
      expect(dist).toBeLessThan(20);
    }

    expect(movedCount).toBeGreaterThan(0);
  });

  it('respects closed edges and edge directionality', () => {
    const directedVenue: VenueGraph = {
      id: 'directed-test',
      name: 'Directed Test Venue',
      description: 'Two-node one-way graph with closed return edge.',
      bounds: { widthMeters: 200, heightMeters: 100 },
      nodes: [
        { id: 'start', name: 'Start', type: 'entrance', position: { x: 20, y: 50 }, capacity: 100 },
        { id: 'end', name: 'End', type: 'stage', position: { x: 180, y: 50 }, capacity: 100 },
      ],
      edges: [
        {
          id: 'open-forward',
          fromNodeId: 'start',
          toNodeId: 'end',
          distanceMeters: 160,
          widthMeters: 6,
          bidirectional: false,
          isOpen: true,
        },
        {
          id: 'closed-back',
          fromNodeId: 'end',
          toNodeId: 'start',
          distanceMeters: 160,
          widthMeters: 6,
          bidirectional: true,
          isOpen: false,
        },
      ],
      facilities: [],
    };

    const sim = new CrowdSimulation(directedVenue, {
      population: 20,
      seed: 7,
      tickIntervalMs: 1000,
    });

    for (let t = 0; t < 150; t++) {
      const snap = sim.step();
      expect(snap.edgeOccupancy?.['closed-back'] ?? 0).toBe(0);
    }
  });

  it('computes spatial density cells and preserves population totals', () => {
    const sim = new CrowdSimulation(WINTER_FESTIVAL_VENUE, {
      population: 350,
      seed: 1234,
    });

    for (let t = 0; t < 25; t++) {
      const snap = sim.step();
      expect(snap.totalAgents).toBe(350);
      expect(snap.agents.length).toBe(350);

      const cellAgentSum = snap.densityCells.reduce((sum, c) => sum + c.agentCount, 0);
      expect(cellAgentSum).toBe(350);

      const nodeOccSum = Object.values(snap.nodeOccupancy ?? {}).reduce((a, b) => a + b, 0);
      const edgeOccSum = Object.values(snap.edgeOccupancy ?? {}).reduce((a, b) => a + b, 0);
      expect(nodeOccSum + edgeOccSum).toBe(350);
    }
  });

  it('resets cleanly back to tick 0 and supports population updates', () => {
    const sim = new CrowdSimulation(WINTER_FESTIVAL_VENUE, {
      population: 300,
      seed: 555,
    });

    const tick0 = sim.getSnapshot();
    sim.step();
    sim.step();
    expect(sim.getTick()).toBe(2);

    const resetSnap = sim.reset();
    expect(resetSnap.tick).toBe(0);
    expect(resetSnap.agents).toEqual(tick0.agents);

    const resizedSnap = sim.setPopulation(420);
    expect(resizedSnap.tick).toBe(0);
    expect(resizedSnap.totalAgents).toBe(420);
    expect(resizedSnap.agents.length).toBe(420);
  });

  it('supports reopening initially closed edges and closing initially open edges dynamically', () => {
    const venue: VenueGraph = {
      id: 'dynamic-edge-test',
      name: 'Dynamic Edge Test Venue',
      description: 'Two-node graph with one initially closed edge and one initially open edge.',
      bounds: { widthMeters: 200, heightMeters: 100 },
      nodes: [
        { id: 'n1', name: 'Entrance', type: 'entrance', position: { x: 20, y: 50 }, capacity: 100 },
        { id: 'n2', name: 'Stage', type: 'stage', position: { x: 180, y: 50 }, capacity: 100 },
      ],
      edges: [
        {
          id: 'edge-initially-closed',
          fromNodeId: 'n1',
          toNodeId: 'n2',
          distanceMeters: 100,
          widthMeters: 6,
          bidirectional: true,
          isOpen: false,
        },
        {
          id: 'edge-initially-open',
          fromNodeId: 'n1',
          toNodeId: 'n2',
          distanceMeters: 140,
          widthMeters: 6,
          bidirectional: true,
          isOpen: true,
        },
      ],
      facilities: [],
    };

    const sim = new CrowdSimulation(venue, {
      population: 30,
      seed: 101,
      tickIntervalMs: 1000,
    });

    // 1. Initially closed edge is not traversed; fixture stays immutable
    for (let t = 0; t < 20; t++) {
      const snap = sim.step();
      expect(snap.edgeOccupancy?.['edge-initially-closed'] ?? 0).toBe(0);
    }
    expect(venue.edges[0]?.isOpen).toBe(false);
    expect(sim.isEdgeCurrentlyOpen('edge-initially-closed')).toBe(false);

    // 2. Reopen initially closed edge -> becomes traversable (shorter than 140m edge)
    sim.setEdgeOpen('edge-initially-closed', true);
    expect(sim.isEdgeCurrentlyOpen('edge-initially-closed')).toBe(true);
    expect(venue.edges[0]?.isOpen).toBe(false);

    let sawReopenedEdgeUsed = false;
    for (let t = 0; t < 120; t++) {
      const snap = sim.step();
      if ((snap.edgeOccupancy?.['edge-initially-closed'] ?? 0) > 0) {
        sawReopenedEdgeUsed = true;
        break;
      }
    }
    expect(sawReopenedEdgeUsed).toBe(true);

    // 3. Close both edges -> pathfinding cannot select closed edges; in-transit agents clear without teleporting
    sim.setEdgeOpen('edge-initially-closed', false);
    sim.setEdgeOpen('edge-initially-open', false);
    expect(sim.isEdgeCurrentlyOpen('edge-initially-closed')).toBe(false);
    expect(sim.isEdgeCurrentlyOpen('edge-initially-open')).toBe(false);

    // After enough ticks for any mid-edge agents to clear (140m at >=1.3 m/s <= 110 ticks), both edges have 0 occupancy
    for (let t = 0; t < 120; t++) {
      sim.step();
    }
    const isolatedSnap = sim.step();
    expect(isolatedSnap.edgeOccupancy?.['edge-initially-closed'] ?? 0).toBe(0);
    expect(isolatedSnap.edgeOccupancy?.['edge-initially-open'] ?? 0).toBe(0);

    // 4. Reopen edge-initially-open -> reachability is restored and agents traverse it again
    sim.setEdgeOpen('edge-initially-open', true);
    let restoredTraffic = false;
    for (let t = 0; t < 60; t++) {
      const snap = sim.step();
      if ((snap.edgeOccupancy?.['edge-initially-open'] ?? 0) > 0) {
        restoredTraffic = true;
        break;
      }
    }
    expect(restoredTraffic).toBe(true);
  });
});
