/**
 * Regression harness for computeDailySavings().
 * Run via: node tests/daily_savings.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WWW = join(__dirname, '..', 'custom_components/charging_assistant/www');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const { computeDailySavings } = await import(
    pathToFileURL(join(WWW, 'js/chart-helpers.js')).href
  );

  const kpis = { sessionEnergy: 2, sessionCost: 0.30, avgForecastPrice: 0.15 };
  const state = {
    has_price_entity: true,
    update_interval_s: 1800,
    price_forecast: [0.10, 0.10, 0.20, 0.20],
    power_forecast: [3.6, 3.6, 0, 0],
    session_energy: 2,
    session_cost: 0.30,
  };

  const savings = computeDailySavings(state, kpis);
  assert(typeof savings === 'number', 'expected numeric savings');
  assert(savings >= 0, 'savings must not be negative');

  const idleKpis = { sessionEnergy: 0, sessionCost: 0, avgForecastPrice: 0.15 };
  const idleState = {
    has_price_entity: true,
    update_interval_s: 1800,
    price_forecast: [0.10, 0.10, 0.20, 0.20],
    power_forecast: [0, 0, 0, 0],
  };
  const idleSavings = computeDailySavings(idleState, idleKpis);
  assert(idleSavings === 0, 'no energy today should yield zero savings');

  const noPrice = computeDailySavings({ ...state, has_price_entity: false }, kpis);
  assert(noPrice === null, 'missing price entity should return null');

  console.log('daily savings harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
