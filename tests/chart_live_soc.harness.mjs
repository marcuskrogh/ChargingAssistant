/**
 * Regression harness: overview plots anchor at live SoC, not stale MPC data.
 *
 * Run: node tests/chart_live_soc.harness.mjs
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
  const {
    anchorSocForecastAtLive,
    bridgeHistoryToLiveSoc,
    buildUnifiedTimeline,
    computePlanKpis,
  } = await import(pathToFileURL(join(WWW, 'js/chart-helpers.js')).href);
  const { computeKpis } = await import(pathToFileURL(join(WWW, 'js/kpi-engine.js')).href);

  const anchored = anchorSocForecastAtLive([50, 52, 58, 70], 72);
  assert(anchored[0] === 72, 'forecast should start at live SoC');
  assert(anchored[3] === 92, 'forecast tail should shift with the anchor');

  const unchanged = anchorSocForecastAtLive([71.6, 75], 72);
  assert(unchanged[0] === 71.6, 'small drift should not re-anchor');

  const nowMs = Date.now();
  const bridged = bridgeHistoryToLiveSoc(
    [{ ms: nowMs - 600000, soc: 50, power: 0, conn: true }],
    nowMs,
    72,
    3.6,
    true,
  );
  assert(bridged.length === 2, 'history should gain a NOW bridge point');
  assert(bridged[1].soc === 72, 'bridge point should use live SoC');

  const state = {
    currency: 'kr',
    plugged_in: true,
    car_connected: true,
    car_reachable: true,
    system_enabled: true,
    has_price_entity: true,
    has_soc_sensor: true,
    soc: 72,
    optimal_power: 3.6,
    min_soc_pct: 20,
    target_soc_pct: 80,
    horizon: 4,
    update_interval_s: 1800,
    price_forecast: [0.12, 0.11, 0.15, 0.10],
    power_forecast: [0, 3.6, 3.6, 0],
    soc_forecast: [50, 52, 58, 70],
    price_now: 0.12,
    history: [{
      t: new Date(nowMs - 3600000).toISOString(),
      soc: 50,
      power: 0,
      car_connected: true,
    }],
  };

  const kpis = computeKpis(state);
  const plan = computePlanKpis(state);
  const html = buildUnifiedTimeline(state, kpis, plan);

  assert(html.includes('ov-timeline-stack'), 'timeline should render');
  assert(plan.finalSocPct === 92, 'plan KPIs should use anchored forecast');
  assert(
    html.includes('Battery 72% now'),
    'accessibility summary should reflect live SoC',
  );

  console.log('chart live soc harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
