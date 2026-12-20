import type { CongestionLevel, DensityCell } from '../types/crowd.js';
import type { Coordinates, VenueGraph } from '../types/venue.js';

export interface DensityGrid {
  cellSizeMeters: number;
  cols: number;
  rows: number;
  cellAreaSqM: number;
  cells: DensityCell[];
}

/**
 * Classifies spatial density (agents / m^2) into a congestion level.
 * Thresholds are calibrated for 25m x 25m cells (625 m^2) with 300-500 simulated agents.
 */
export function classifyDensity(densityPerSqM: number): CongestionLevel {
  if (densityPerSqM >= 0.045) return 'critical';
  if (densityPerSqM >= 0.025) return 'high';
  if (densityPerSqM >= 0.01) return 'moderate';
  return 'low';
}

export function createDensityGrid(venue: VenueGraph, cellSizeMeters = 25): DensityGrid {
  const cols = Math.max(1, Math.ceil(venue.bounds.widthMeters / cellSizeMeters));
  const rows = Math.max(1, Math.ceil(venue.bounds.heightMeters / cellSizeMeters));
  const cellAreaSqM = cellSizeMeters * cellSizeMeters;
  const cells: DensityCell[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const minX = col * cellSizeMeters;
      const minY = row * cellSizeMeters;
      cells.push({
        id: `cell-${row}-${col}`,
        row,
        col,
        bounds: {
          minX,
          minY,
          maxX: Math.min(venue.bounds.widthMeters, minX + cellSizeMeters),
          maxY: Math.min(venue.bounds.heightMeters, minY + cellSizeMeters),
        },
        agentCount: 0,
        densityPerSqM: 0,
        congestionLevel: 'low',
      });
    }
  }

  return {
    cellSizeMeters,
    cols,
    rows,
    cellAreaSqM,
    cells,
  };
}

/**
 * Updates pre-allocated density cells in place from current agent positions.
 */
export function updateDensityGrid(
  grid: DensityGrid,
  positions: readonly Coordinates[],
): void {
  const { cells, cols, rows, cellSizeMeters, cellAreaSqM } = grid;

  for (let i = 0; i < cells.length; i++) {
    cells[i]!.agentCount = 0;
  }

  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i]!;
    const col = Math.min(cols - 1, Math.max(0, Math.floor(pos.x / cellSizeMeters)));
    const row = Math.min(rows - 1, Math.max(0, Math.floor(pos.y / cellSizeMeters)));
    const cell = cells[row * cols + col];
    if (cell) {
      cell.agentCount += 1;
    }
  }

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]!;
    const density = cell.agentCount / cellAreaSqM;
    cell.densityPerSqM = Number(density.toFixed(5));
    cell.congestionLevel = classifyDensity(density);
  }
}

export function computeOverallCongestion(cells: readonly DensityCell[]): CongestionLevel {
  let criticalCount = 0;
  let highCount = 0;
  let moderateCount = 0;

  for (let i = 0; i < cells.length; i++) {
    const level = cells[i]!.congestionLevel;
    if (level === 'critical') criticalCount += 1;
    else if (level === 'high') highCount += 1;
    else if (level === 'moderate') moderateCount += 1;
  }

  if (criticalCount >= 3) return 'critical';
  if (criticalCount >= 1 || highCount >= 4) return 'high';
  if (highCount >= 1 || moderateCount >= 5) return 'moderate';
  return 'low';
}
