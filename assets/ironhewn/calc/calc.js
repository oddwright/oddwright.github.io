// Strength math: estimated 1RM, rep-max tables, volume, plates and warm-ups.
// Everything here is unit-agnostic (works in kg or lb) and side-effect free.

import { isNum } from './util.js';

/** Up to here the two formulas are averaged; they give the same number at 10 reps, so nothing jumps there. */
const BOTH_TO = 10;

/** Estimated one-rep max. Averages Epley and Brzycki up to 10 reps (they bracket each other well there), and is
 *  Epley's alone above: Brzycki runs off to infinity near 37 reps, which made a light set of 30 worth three times its
 *  weight (IR-154). On the bench, Epley is within 3% of what people were measured to lift for 14 and 20 reps and within
 *  6% at 33 and 40 (Reynolds 2006, doi:10.1519/R-15304.1; Nuzzo 2024, doi:10.1007/s40279-023-01937-7).
 *  RPE stays out: PRs and ranks compare sets logged with and without it, so reps in reserve would read as a
 *  stronger lift. */
export function e1rm(weight, reps) {
  if (!isNum(weight) || !isNum(reps) || weight <= 0 || reps <= 0) return 0;
  if (reps <= 1) return weight;
  const epley = weight * (1 + reps / 30);
  return reps <= BOTH_TO ? (epley + weight * (36 / (37 - reps))) / 2 : epley;
}

/** Weight you can likely move for `reps` given a 1RM (inverse of e1rm). */
export function weightForReps(oneRm, reps) {
  if (!oneRm || reps <= 0) return 0;
  if (reps === 1) return oneRm;
  const ep = oneRm / (1 + reps / 30);
  return reps <= BOTH_TO ? (ep + (oneRm * (37 - reps)) / 36) / 2 : ep;
}

/** Reps you can likely do at `load` given a 1RM (inverse of weightForReps), as a fraction; 0 if n/a. */
export function repsForWeight(oneRm, load) {
  if (!(oneRm > 0) || !(load > 0)) return 0;
  if (load >= oneRm) return 1;
  // weightForReps falls as reps rise
  let lo = 1, hi = 100;
  if (load <= weightForReps(oneRm, hi)) return hi;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (weightForReps(oneRm, mid) > load) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Percent of 1RM for a rep count (handy for program tables). */
export const pctForReps = (reps) => weightForReps(100, reps) / 100;

export function repMaxTable(oneRm, max = 12) {
  return Array.from({ length: max }, (_, i) => ({ reps: i + 1, weight: weightForReps(oneRm, i + 1) }));
}

/** Round to the nearest loadable increment. */
export function roundTo(v, step) {
  if (!step) return v;
  return Math.round(v / step) * step;
}

/**
 * Plates for ONE side of the bar: the biggest first, and when that leaves a rest, the fewest plates that come closest
 * without going over (15 a side from 10s and 15s, not 10 and a rest; IR-158).
 */
export function plateBreakdown(total, bar, plates) {
  const sorted = [...plates].filter((p) => p > 0).sort((a, b) => b - a);
  let side = (total - bar) / 2;
  if (side < 0) return { perSide: [], remainder: total - bar, achievable: bar };
  let out = [];
  for (const p of sorted) {
    while (side >= p - 1e-9) { out.push(p); side -= p; }
  }
  if (side > 1e-9) {
    const best = closest((total - bar) / 2, sorted);
    if (best && best.rest < side - 1e-9) { out = best.out; side = best.rest; }
  }
  const loaded = out.reduce((a, b) => a + b, 0) * 2 + bar;
  return { perSide: out, remainder: Math.round(side * 2 * 1000) / 1000, achievable: loaded };
}

/** The most these plates (as many of each as needed) make up to `side`, in the fewest plates: { out, rest }. */
function closest(side, sorted) {
  const g = (v) => Math.round(v * 100), top = Math.floor(side * 100 + 1e-6);   // whole hundredths: 1.25 kg is 125
  if (top > 100000) return null;
  const n = new Array(top + 1).fill(Infinity), from = new Array(top + 1).fill(0);
  n[0] = 0;
  for (let v = 1; v <= top; v++) for (const p of sorted) if (g(p) > 0 && g(p) <= v && n[v - g(p)] + 1 < n[v]) { n[v] = n[v - g(p)] + 1; from[v] = p; }
  let v = top;
  while (n[v] === Infinity) v--;
  const out = [], rest = side - v / 100;
  while (v > 0) { out.push(from[v]); v -= g(from[v]); }
  return { out: out.sort((a, b) => b - a), rest };
}

/**
 * The nearest total these plates can make on this bar (as many of each plate as needed): the bar plus pairs of
 * the smallest plate. Never less than the bar. With no plates, the bar.
 */
export function roundToPlates(total, bar, plates) {
  const small = Math.min(...(plates || []).filter((p) => p > 0));
  if (!Number.isFinite(small) || !(total > bar)) return bar;
  return Math.round((bar + roundTo(total - bar, small * 2)) * 1000) / 1000;
}

const BAR_LOADED = new Set(['barbell', 'smith', 'trap_bar']);

/**
 * Warm-up ladder towards a working weight. `plates` (the gym's, same unit as the weights): bar-loaded warm-ups
 * round to what those plates make on that bar, so a gym without small plates gets loads it can build. `straight`: the
 * straight bar's weight, which sets how many sets there are (a light Smith bar doesn't make a light squat a heavy one).
 */
export function warmupSets(working, { bar = 20, straight = bar, step = 2.5, equip = 'barbell', reps = 5, plates = null } = {}) {
  if (!working || working <= 0) return [];
  const byPlates = plates?.length && BAR_LOADED.has(equip);
  const round = byPlates ? (v) => roundToPlates(v, bar, plates) : (v) => Math.max(equip === 'barbell' || equip === 'ez_bar' ? bar : step, roundTo(v, step));
  let scheme;
  if (BAR_LOADED.has(equip)) {
    scheme = working < straight * 2
      ? [[0, 10], [0.6, 5]]
      : working < straight * 3.5
        ? [[0, 10], [0.5, 5], [0.7, 3], [0.85, 1]]
        : [[0, 10], [0.4, 5], [0.55, 4], [0.7, 3], [0.8, 2], [0.9, 1]];
  } else {
    scheme = [[0.5, Math.max(8, reps + 2)], [0.75, Math.max(4, Math.round(reps / 2))]];
  }
  const out = [];
  for (const [pct, r] of scheme) {
    const w = pct === 0 ? bar : round(working * pct);
    if (w >= working) continue;
    if (out.length && out[out.length - 1].w === w) continue;
    out.push({ w, r });
  }
  return out;
}

/** Sum of weight × reps for completed working sets of a weight-based item. */
export function setVolume(set, type, bodyweight = 0) {
  if (!set.done || set.t === 'w') return 0;
  const r = set.r || 0;
  switch (type) {
    case 'weight_reps': return (set.w || 0) * r;
    case 'weighted_bw': return (bodyweight + (set.w || 0)) * r;
    case 'assisted_bw': return Math.max(0, bodyweight - (set.w || 0)) * r;
    case 'bw_reps': return bodyweight * 0.65 * r;
    default: return 0;
  }
}

/** Effective load used for e1RM / ranking. */
export function effectiveLoad(set, type, bodyweight = 0) {
  switch (type) {
    case 'weight_reps': return set.w || 0;
    case 'weighted_bw': return bodyweight + (set.w || 0);
    case 'assisted_bw': return Math.max(0, bodyweight - (set.w || 0));
    default: return 0;
  }
}

export const WEIGHTED_TYPES = new Set(['weight_reps', 'weighted_bw', 'assisted_bw']);
export const REP_TYPES = new Set(['weight_reps', 'weighted_bw', 'assisted_bw', 'bw_reps']);
