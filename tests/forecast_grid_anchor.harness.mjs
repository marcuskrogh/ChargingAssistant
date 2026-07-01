/**
 * Regression harness: forecast-index → timestamp conversions must anchor at
 * the backend's fixed grid boundary (`state.plan_start`), not at whatever
 * instant the panel happens to render, so charts stay correct even when the
 * MPC solve ran off-grid (e.g. right after a Home Assistant restart).
 *
 * Run: node tests/forecast_grid_anchor.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const { forecastAnchorMs } = await import(pathToFileURL(join(WWW, 'js/utils.js')).href);
  const { computePlanKpis } = await import(pathToFileURL(join(WWW, 'js/chart-helpers.js')).href);

  // forecastAnchorMs prefers the backend-reported plan_start ...
  const planStartIso = '2024-06-15T08:00:00.000Z';
  assert(
    forecastAnchorMs({ plan_start: planStartIso }) === Date.parse(planStartIso),
    'forecastAnchorMs should use state.plan_start when present',
  );

  // ... and falls back to Date.now() when plan_start is missing or invalid.
  const before = Date.now();
  const fallback = forecastAnchorMs({});
  const after = Date.now();
  assert(fallback >= before && fallback <= after, 'forecastAnchorMs should fall back to Date.now()');
  const garbageFallback = forecastAnchorMs({ plan_start: 'not-a-date' });
  assert(garbageFallback >= before && garbageFallback <= after,
    'forecastAnchorMs should fall back to Date.now() for an unparseable plan_start');

  // computePlanKpis must derive targetReachedMs from plan_start, not from
  // render time — otherwise a stale/off-grid plan_start would silently shift
  // every timestamp shown to the user.
  const dtSeconds = 1800; // 30 min
  const planStartMs = Date.now() - 3600 * 1000; // grid boundary one hour in the past
  const state = {
    plan_start: new Date(planStartMs).toISOString(),
    update_interval_s: dtSeconds,
    target_soc_pct: 80,
    soc_forecast: [55, 62, 70, 82, 90],
  };
  const plan = computePlanKpis(state);
  const expectedMs = planStartMs + 3 * dtSeconds * 1000; // index 3 first reaches 82 >= 80
  assert(
    Math.abs(plan.targetReachedMs - expectedMs) < 5,
    `targetReachedMs should be anchored at plan_start + index*dt (got ${plan.targetReachedMs}, expected ${expectedMs})`,
  );

  // Without plan_start, behaviour degrades gracefully to "now"-anchored
  // (legacy behaviour), never throwing.
  const legacyState = { ...state, plan_start: undefined };
  const legacyPlan = computePlanKpis(legacyState);
  assert(typeof legacyPlan.targetReachedMs === 'number', 'legacy state without plan_start should still compute a KPI');

  console.log('forecast grid anchor harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
