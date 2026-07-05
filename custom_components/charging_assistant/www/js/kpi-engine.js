/**
 * kpi-engine.js
 * KPI computation layer for the Charging Assistant panel.
 *
 * Takes the raw coordinator state dict returned by
 * `charging_assistant/get_panel_state` and produces a clean, typed KPI object
 * that page modules can render without needing to know the backend schema.
 */

import { mean, forecastAnchorMs } from './utils.js';

/**
 * Compute all derived KPIs from the coordinator state dict.
 *
 * @param {Object} state - Raw panel state from coordinator.get_panel_state()
 * @returns {Object} KPI object (see typedef below)
 *
 * KPI object shape:
 * {
 *   socPct:            number|null,   // Current state of charge (0–100)
 *   pluggedIn:         boolean,       // Whether EV cable is connected
 *   carConnected:      boolean,       // Alias for pluggedIn
 *   carReachable:      boolean,       // SoC sensor or manual SoC available
 *   isCharging:        boolean,       // Whether power > 0 and car connected
 *   chargingPower:     number|null,   // Current charging power in kW
 *   sessionEnergy:     number|null,   // Energy delivered this session (kWh)
 *   sessionCost:       number|null,   // Cost of this session (currency units)
 *   estimatedFullTime: string|null,   // ISO string of projected target-SoC time
 *   priceNow:          number|null,   // Current electricity price (€/kWh)
 *   avgForecastPrice:  number|null,   // Mean price over the forecast horizon
 *   ocpStatus:         string,        // OCP solver status string
 *   solveMs:           number|null,   // Last solve time in milliseconds
 *   systemEnabled:     boolean,       // Whether smart charging is active
 *   targetSocPct:      number|null,   // Target SoC (%)
 *   minSocPct:         number|null,   // Minimum SoC (%)
 *   departureTime:     string|null,   // Departure ISO string
 *   forceCharging:     boolean,       // Whether force-charge mode is active
 *   batteryCapacity:   number|null,   // Battery capacity in kWh
 *   maxChargePower:    number|null,   // Max charge power in kW
 *   evName:            string,        // EV display name
 * }
 */
export function computeKpis(state) {
  if (!state || typeof state !== 'object') {
    return _emptyKpis();
  }

  const socPct = _num(state.soc);
  const pluggedIn = Boolean(state.plugged_in ?? state.car_connected);
  const carConnected = pluggedIn;
  const atCharger = state.at_charger != null ? Boolean(state.at_charger) : pluggedIn;
  const atHome = state.at_home != null ? Boolean(state.at_home) : null;
  const carReachable = Boolean(state.car_online ?? state.car_reachable);
  const chargingPower = _num(state.optimal_power);
  const isCharging = state.is_charging != null
    ? Boolean(state.is_charging)
    : (pluggedIn && chargingPower != null && chargingPower > 0.05);
  const sessionEnergy = _num(state.session_energy);
  const sessionCost = _num(state.session_cost);
  const solveMs = _num(state.solve_time_ms);
  const systemEnabled = Boolean(state.system_enabled);
  const forceCharging = Boolean(state.force_charging);
  const ocpStatus = typeof state.ocp_status === 'string' ? state.ocp_status : 'unknown';
  const targetSocPct = _num(state.target_soc_pct);
  const minSocPct = _num(state.min_soc_pct);
  const departureTime = state.departure_time || null;
  const batteryCapacity = _num(state.battery_capacity_kwh);
  const maxChargePower = _num(state.max_charge_power_kw);
  const evName = typeof state.ev_name === 'string' ? state.ev_name : 'EV';

  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const priceNow = _num(state.price_now)
    ?? (priceForecast.length > 0 ? _num(priceForecast[0]) : null);
  const avgForecastPrice = mean(priceForecast);

  // Estimated time to reach target SoC.
  const estimatedFullTime = _estimateFullTime(state, socPct, targetSocPct, chargingPower, batteryCapacity);

  return {
    socPct,
    pluggedIn,
    carConnected,
    atCharger,
    atHome,
    carReachable,
    isCharging,
    chargingPower,
    sessionEnergy,
    sessionCost,
    estimatedFullTime,
    priceNow,
    avgForecastPrice,
    ocpStatus,
    solveMs,
    systemEnabled,
    targetSocPct,
    minSocPct,
    departureTime,
    forceCharging,
    batteryCapacity,
    maxChargePower,
    evName,
  };
}

// ── Internal helpers ──────────────────────────────────────────────────────

function _num(v) {
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

/**
 * Estimate when the battery will reach targetSocPct given the SoC forecast.
 *
 * If soc_forecast is available, scan for the first step where SoC >= target.
 * Otherwise fall back to a simple calculation using current charging power.
 *
 * @returns {string|null} ISO datetime string or null
 */
function _estimateFullTime(state, socPct, targetSocPct, chargingPower, batteryCapacity) {
  if (socPct == null || targetSocPct == null) return null;
  if (socPct >= targetSocPct) return null;

  // Try SoC forecast first.
  if (Array.isArray(state.soc_forecast) && state.soc_forecast.length > 0) {
    const dtSeconds = _num(state.update_interval_s) || 900; // default 15 min
    const anchorMs = forecastAnchorMs(state);
    for (let i = 0; i < state.soc_forecast.length; i++) {
      const forecastSoc = _num(state.soc_forecast[i]);
      if (forecastSoc != null && forecastSoc >= targetSocPct) {
        return new Date(anchorMs + i * dtSeconds * 1000).toISOString();
      }
    }
  }

  // Fallback: simple linear estimate.
  if (chargingPower != null && chargingPower > 0 && batteryCapacity != null && batteryCapacity > 0) {
    const remainingKwh = ((targetSocPct - (socPct || 0)) / 100) * batteryCapacity;
    const hoursLeft = remainingKwh / chargingPower;
    if (hoursLeft > 0 && hoursLeft < 48) {
      return new Date(Date.now() + hoursLeft * 3600 * 1000).toISOString();
    }
  }

  return null;
}

function _emptyKpis() {
  return {
    socPct: null,
    pluggedIn: false,
    carConnected: false,
    atCharger: false,
    atHome: null,
    carReachable: false,
    isCharging: false,
    chargingPower: null,
    sessionEnergy: null,
    sessionCost: null,
    estimatedFullTime: null,
    priceNow: null,
    avgForecastPrice: null,
    ocpStatus: 'unknown',
    solveMs: null,
    systemEnabled: false,
    targetSocPct: null,
    minSocPct: null,
    departureTime: null,
    forceCharging: false,
    batteryCapacity: null,
    maxChargePower: null,
    evName: 'EV',
  };
}
