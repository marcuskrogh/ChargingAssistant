/**
 * Multi-state regression harness for the Overview page.
 *
 * Renders renderOverview() across the full state matrix (§G of the design spec)
 * and asserts, for EACH state, that it:
 *   - does not throw
 *   - produces HTML containing `charge-window`  (Tier-3 invariant)
 *   - produces HTML containing the currency string (e.g. `kr`)
 *   - does NOT contain `PAGE ERROR`
 *   - is non-trivial length (> 500 chars)
 *
 * Run via: node tests/overview_states.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function createContainer() {
  return {
    innerHTML: '',
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
}

const conn = {
  async getState() { return {}; },
  async setSmartCharging() { return {}; },
  async sendCommand() { return {}; },
  async setDeparture() { return {}; },
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const DT = 1800;
const HOUR = 3600 * 1000;

function climbingHistory(endSoc = 55, startSoc = 42, points = 8) {
  const now = Date.now();
  const arr = [];
  for (let i = points - 1; i >= 0; i--) {
    const ms = now - i * (DT * 1000);
    const frac = (points - 1 - i) / (points - 1);
    arr.push({
      t: new Date(ms).toISOString(),
      soc: Math.round(startSoc + (endSoc - startSoc) * frac),
      power: frac > 0.4 ? 3.6 : 0,
      car_connected: true,
    });
  }
  return arr;
}

const FC = {
  price_forecast: [0.18, 0.12, 0.09, 0.08, 0.11, 0.22, 0.31, 0.25, 0.14, 0.10, 0.09, 0.13],
  power_forecast: [0, 0, 3.6, 3.6, 3.6, 0, 0, 0, 0, 3.6, 3.6, 0],
  soc_forecast: [55, 55, 62, 70, 78, 80, 80, 80, 80, 86, 92, 92],
};

const common = {
  currency: 'kr',
  car_reachable: true,
  has_price_entity: true,
  has_soc_sensor: true,
  has_charger_entity: true,
  has_car_connected_sensor: true,
  min_soc_pct: 20,
  target_soc_pct: 80,
  car_max_soc_pct: 100,
  horizon: 12,
  update_interval_s: DT,
  battery_capacity_kwh: 60,
  max_charge_power_kw: 7.4,
  ev_name: 'Tesla Model 3',
  price_now: 0.18,
  session_energy: 8.4,
  session_cost: 1.92,
  departure_time: new Date(Date.now() + 5 * HOUR).toISOString(),
};

// ── Full state matrix ───────────────────────────────────────────────────────
const STATES = {
  'plugged-charging-history': {
    ...common, ...FC, plugged_in: true, car_connected: true, system_enabled: true,
    optimal_power: 3.6, soc: 55, history: climbingHistory(55, 42),
  },
  'plugged-smart-idle': {
    ...common, ...FC, plugged_in: true, car_connected: true, system_enabled: true,
    optimal_power: 0, soc: 78,
  },
  'unplugged': {
    ...common, ...FC, plugged_in: false, car_connected: false, system_enabled: true,
    optimal_power: 0, soc: 68, departure_time: null,
  },
  'advisory': {
    ...common, ...FC, plugged_in: true, car_connected: true, system_enabled: true,
    advisory_mode: true, has_charger_entity: false, optimal_power: 0, soc: 50,
    history: climbingHistory(50, 44),
  },
  'manual-control': {
    ...common, ...FC, plugged_in: true, car_connected: true, system_enabled: false,
    optimal_power: 0, soc: 60,
  },
  'force-charging': {
    ...common, ...FC, plugged_in: true, car_connected: true, system_enabled: true,
    force_charging: true, optimal_power: 7.4, soc: 40, history: climbingHistory(40, 30),
  },
  'no-price-entity': {
    ...common, ...FC, has_price_entity: false, price_now: null,
    plugged_in: true, car_connected: true, system_enabled: false, optimal_power: 0, soc: 55,
  },
  'no-soc-sensor': {
    ...common, ...FC, has_soc_sensor: false, manual_soc_set: true,
    plugged_in: true, car_connected: true, system_enabled: true, optimal_power: 3.6, soc: 45,
  },
  'soc-null': {
    ...common, ...FC, plugged_in: true, car_connected: true, system_enabled: true,
    optimal_power: 3.6, soc: null,
  },
  'no-forecast': {
    ...common, plugged_in: true, car_connected: true, system_enabled: true,
    optimal_power: 0, soc: 62, price_forecast: [], power_forecast: [], soc_forecast: [],
    history: climbingHistory(62, 55),
  },
  'car-offline': {
    ...common, ...FC, plugged_in: true, car_connected: true, car_reachable: false,
    system_enabled: true, optimal_power: 3.6, soc: 55,
  },
  // Minimal, harness-like state (no history; matches the existing render harness).
  'minimal-harness': {
    currency: 'kr', plugged_in: true, car_connected: true, car_reachable: true,
    system_enabled: true, has_price_entity: true, has_soc_sensor: true,
    soc: 55, min_soc_pct: 20, target_soc_pct: 80, horizon: 4, update_interval_s: DT,
    price_forecast: [0.12, 0.11, 0.15, 0.10], power_forecast: [0, 3.6, 3.6, 0],
    soc_forecast: [55, 62, 70, 78], price_now: 0.12,
  },
};

async function main() {
  const { renderOverview } = await import(
    pathToFileURL(join(WWW, 'js/pages/overview.js')).href
  );

  let count = 0;
  for (const [name, state] of Object.entries(STATES)) {
    const container = createContainer();
    let html;
    try {
      renderOverview(container, state, conn);
      html = container.innerHTML;
    } catch (err) {
      throw new Error(`state "${name}" threw during render: ${err && err.stack || err}`);
    }
    assert(typeof html === 'string', `state "${name}": innerHTML not a string`);
    assert(html.length > 500, `state "${name}": HTML suspiciously short (${html.length} chars)`);
    assert(html.includes('charge-window'), `state "${name}": missing charge-window element`);
    assert(html.includes('kr'), `state "${name}": missing currency string`);
    assert(!html.includes('PAGE ERROR'), `state "${name}": contains PAGE ERROR`);
    count++;
  }

  console.log(`overview states harness: ok (${count} states)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
