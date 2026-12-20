export * from './types/venue.js';
export * from './types/crowd.js';
export * from './types/operations.js';
export * from './types/simulation.js';
export { WINTER_FESTIVAL_VENUE } from './fixtures/winterFestivalVenue.js';
export { CrowdSimulation, type SimulationConfig } from './simulation/CrowdSimulation.js';
export { SeededRng } from './simulation/prng.js';
export {
  classifyDensity,
  computeOverallCongestion,
  createDensityGrid,
  updateDensityGrid,
  type DensityGrid,
} from './simulation/density.js';
