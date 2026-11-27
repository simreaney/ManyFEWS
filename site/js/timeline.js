/**
 * The flood timeline: depth at one percentile at every forecast step, reduced
 * to what the map needs - when each cell first floods, for how many steps, and
 * a compact copy of each wet step's depth for the time slider.
 *
 * The depth emulator is a steady-state function of river flow, so "arrival"
 * here is the first six-hour step whose flow is high enough to wet the cell.
 * There is no flood-wave travel time in it, and nothing finer than one step
 * can be resolved.
 */

/** A cell counts as flooded when deeper than this, matching FloodEmulator.wetCells. */
export const WET_DEPTH_M = 0.01;

const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * @param {import('./emulator.js').FloodEmulator} emulator
 * @param {Float64Array[]} pooledPerStep sorted flows per step
 * @param {number} pct percentile, 0..100
 * @param {{onProgress?: (fraction: number) => void, isCancelled?: () => boolean}} [hooks]
 * @returns {Promise<object|null>} null if cancelled
 */
export async function computeTimeline(emulator, pooledPerStep, pct, { onProgress, isCancelled } = {}) {
  const { n, channel } = emulator;
  const nSteps = pooledPerStep.length;
  // Below the lowest per-cell threshold, every cell is dry whatever the
  // percentile - that is most steps in most forecasts, and costs nothing.
  const lowestWettingFlow = Math.min(...emulator.meta.min_q_levels);

  const arrival = new Int16Array(n).fill(-1);  // first wet step, -1 if never
  const wetSteps = new Uint16Array(n);         // number of wet steps
  const stepWet = new Uint32Array(nSteps);     // wet cells per step
  const stepMax = new Float32Array(nSteps);    // deepest cell per step, m
  const stepSum = new Float64Array(nSteps);    // summed depth of wet cells, m
  const stepDepthCm = new Map();               // step -> Uint16Array depth in cm, wet steps only

  for (let s = 0; s < nSteps; s++) {
    if (isCancelled?.()) return null;
    const pooled = pooledPerStep[s];
    if (pooled[pooled.length - 1] < lowestWettingFlow) continue;

    const depth = emulator.depthPercentile(pooled, pct);
    let cm = null;
    let wet = 0, max = 0, sum = 0;
    for (let i = 0; i < n; i++) {
      const d = depth[i];
      if (channel[i] || !(d > WET_DEPTH_M)) continue;
      if (!cm) cm = new Uint16Array(n);
      cm[i] = Math.min(65535, Math.max(1, Math.round(d * 100)));
      wet++;
      sum += d;
      if (d > max) max = d;
      wetSteps[i]++;
      if (arrival[i] < 0) arrival[i] = s;
    }
    stepWet[s] = wet;
    stepMax[s] = max;
    stepSum[s] = sum;
    if (cm) stepDepthCm.set(s, cm);

    onProgress?.((s + 1) / nSteps);
    await yieldToBrowser();
  }

  // Whole-forecast summaries, so the map's stats never loop over every cell.
  const arrivalsPerStep = new Uint32Array(nSteps);
  let everWet = 0, maxWetSteps = 0;
  const cellsWetForAtLeast = new Uint32Array(nSteps + 1); // [k] = cells wet for exactly k steps
  for (let i = 0; i < n; i++) {
    if (arrival[i] < 0) continue;
    everWet++;
    arrivalsPerStep[arrival[i]]++;
    cellsWetForAtLeast[wetSteps[i]]++;
    if (wetSteps[i] > maxWetSteps) maxWetSteps = wetSteps[i];
  }
  // Turn the exact counts into "at least k" counts.
  for (let k = nSteps - 1; k >= 0; k--) cellsWetForAtLeast[k] += cellsWetForAtLeast[k + 1];

  let firstWetStep = -1;
  for (let s = 0; s < nSteps; s++) if (stepWet[s]) { firstWetStep = s; break; }

  onProgress?.(1);
  return {
    pct, nSteps, arrival, wetSteps, stepWet, stepMax, stepSum, stepDepthCm,
    arrivalsPerStep, everWet, maxWetSteps, cellsWetForAtLeast, firstWetStep,
  };
}
