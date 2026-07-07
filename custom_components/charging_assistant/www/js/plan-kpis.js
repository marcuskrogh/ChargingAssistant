/**
 * plan-kpis.js — plan KPI and savings derivations from forecast arrays.
 */

import { forecastAnchorMs } from './utils.js';
import { anchorSocForecastAtLive } from './chart-primitives.js';

/**
 * Derive plan KPIs from forecast arrays in `state`:
 *   plannedEnergyKwh  — sum of power * dt over the horizon
 *   estimatedCost     — sum of power * dt * price (currency units)
 *   finalSocPct       — last value of soc_forecast
 *   targetReachedTime — Date (ms) the trajectory first reaches targetSocPct, or null
 * Any KPI that cannot be computed from available data is returned as null.
 *
 * @param {object} state - panel state.
 * @returns {{plannedEnergyKwh:number|null, estimatedCost:number|null, finalSocPct:number|null, targetReachedMs:number|null}}
 */
export function computePlanKpis(state) {
  const liveSoc = state.soc != null ? Number(state.soc) : null;
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const socForecast   = anchorSocForecastAtLive(
    Array.isArray(state.soc_forecast) ? state.soc_forecast : [],
    liveSoc != null && !isNaN(liveSoc) ? liveSoc : null,
  );
  const dtSeconds     = state.update_interval_s || 1800;
  const dtHours       = dtSeconds / 3600;

  let plannedEnergyKwh = null;
  let estimatedCost    = null;
  if (powerForecast.length) {
    plannedEnergyKwh = 0;
    estimatedCost    = 0;
    let anyPrice = false;
    for (let i = 0; i < powerForecast.length; i++) {
      const p = Number(powerForecast[i]);
      if (isNaN(p)) continue;
      const e = p * dtHours;
      plannedEnergyKwh += e;
      const price = Number(priceForecast[i]);
      if (!isNaN(price)) { estimatedCost += e * price; anyPrice = true; }
    }
    if (!anyPrice) estimatedCost = null;
  }

  let finalSocPct = null;
  for (let i = socForecast.length - 1; i >= 0; i--) {
    const s = Number(socForecast[i]);
    if (!isNaN(s)) { finalSocPct = s; break; }
  }

  let targetReachedMs = null;
  const target = state.target_soc_pct;
  if (target != null && socForecast.length) {
    const startMs = forecastAnchorMs(state);
    for (let i = 0; i < socForecast.length; i++) {
      const s = Number(socForecast[i]);
      if (!isNaN(s) && s >= target) { targetReachedMs = startMs + i * dtSeconds * 1000; break; }
    }
  }

  return { plannedEnergyKwh, estimatedCost, finalSocPct, targetReachedMs };
}

/**
 * Daily savings vs charging the same energy at today's average forecast price.
 * Includes session energy/cost so far plus planned charging until local midnight.
 * Never returns a negative value. Returns 0 when there is no energy today but
 * price data exists; returns null when price data is unavailable.
 *
 * @param {object} state - panel state.
 * @param {object} kpis  - computeKpis() output.
 * @returns {number|null}
 */
export function computeDailySavings(state, kpis) {
  if (!state?.has_price_entity) return null;

  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  if (!powerForecast.length || !priceForecast.length) return null;

  const dtSeconds = state.update_interval_s || 1800;
  const dtHours   = dtSeconds / 3600;
  const dtMs      = dtSeconds * 1000;
  const anchorMs  = forecastAnchorMs(state);
  const now       = new Date();
  const endMs     = new Date(
    now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0,
  ).getTime();

  let plannedEnergy = 0;
  let plannedCost   = 0;
  const todayPrices = [];

  for (let i = 0; i < powerForecast.length; i++) {
    const slotStart = anchorMs + i * dtMs;
    if (slotStart >= endMs) break;

    const price = Number(priceForecast[i]);
    if (!isNaN(price)) todayPrices.push(price);

    const p = Number(powerForecast[i]);
    if (isNaN(p) || p <= 0) continue;
    const e = p * dtHours;
    plannedEnergy += e;
    if (!isNaN(price)) plannedCost += e * price;
  }

  const sessionEnergy = kpis?.sessionEnergy != null ? Math.max(0, kpis.sessionEnergy) : 0;
  const sessionCost   = kpis?.sessionCost   != null ? Math.max(0, kpis.sessionCost)   : 0;
  const totalEnergy   = sessionEnergy + plannedEnergy;
  const totalCost     = sessionCost + plannedCost;

  let avgPrice = null;
  if (todayPrices.length) {
    avgPrice = todayPrices.reduce((a, b) => a + b, 0) / todayPrices.length;
  } else if (kpis?.avgForecastPrice != null) {
    avgPrice = kpis.avgForecastPrice;
  }
  if (avgPrice == null) return null;

  if (totalEnergy <= 0.001) return 0;

  return Math.max(0, totalEnergy * avgPrice - totalCost);
}

// ── Unified Overview timeline (history → NOW → forecast) ───────────────────

/**
 * Find the index of the cheapest contiguous `slots`-wide price window within
 * `prices`. Scans the forecast for the lowest mean over a sliding window.
 * Shared by cheapestWindowStartMs() (KPI cards) and the price bar chart's
 * cheapest-window underline, so both agree on the same window.
 *
 * @param {Array<number>} prices  - forecast prices (per interval).
 * @param {number} slots          - window width in intervals (default 3).
 * @returns {number|null} start index of the window, or null when too few valid prices.
 */
export function cheapestWindowIndex(prices, slots = 3) {
  const arr = Array.isArray(prices) ? prices.map(Number) : [];
  if (arr.length < slots) return null;
  let bestIdx = null;
  let bestMean = Infinity;
  for (let i = 0; i + slots <= arr.length; i++) {
    let sum = 0;
    let valid = 0;
    for (let k = 0; k < slots; k++) {
      const v = arr[i + k];
      if (!isNaN(v)) { sum += v; valid++; }
    }
    if (valid === 0) continue;
    const m = sum / valid;
    if (m < bestMean) { bestMean = m; bestIdx = i; }
  }
  return bestIdx;
}

/**
 * Find the start time (ms) of the cheapest contiguous `slots`-wide price window
 * within `prices`. See cheapestWindowIndex() for the underlying scan.
 *
 * @param {Array<number>} prices  - forecast prices (per interval).
 * @param {number} dtMs           - interval length in ms.
 * @param {number} nowMs          - forecast start time in ms.
 * @param {number} slots          - window width in intervals (default 3).
 * @returns {number|null} ms of the window start, or null when too few valid prices.
 */
export function cheapestWindowStartMs(prices, dtMs, nowMs, slots = 3) {
  const bestIdx = cheapestWindowIndex(prices, slots);
  return bestIdx == null ? null : nowMs + bestIdx * dtMs;
}