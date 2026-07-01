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
    buildHistoryPriceStepLine,
    buildUnifiedTimeline,
    computePlanKpis,
    trimLeadingSocOutliers,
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

  const trimmed = trimLeadingSocOutliers(
    [
      { ms: nowMs - 7200000, soc: 50, power: 0, conn: true },
      { ms: nowMs - 3600000, soc: 66, power: 3.6, conn: true },
      { ms: nowMs - 1800000, soc: 67, power: 0, conn: true },
    ],
    67,
  );
  assert(trimmed.length === 2, 'stale leading placeholder should be trimmed');
  assert(trimmed[0].soc === 66, 'history should start at the first credible reading');

  // Historical price step-line: one segment per recorded point, extending to
  // the end timestamp; points without a price break the line.
  const priceStep = buildHistoryPriceStepLine(
    [
      { ms: nowMs - 3600000, price: 0.20 },
      { ms: nowMs - 1800000, price: 0.30 },
      { ms: nowMs - 900000, price: NaN },
    ],
    nowMs,
    (ms) => (ms - (nowMs - 3600000)) / 3600000 * 100,
    (p) => 100 - p * 100,
  );
  assert(priceStep.includes('<path'), 'history price line should emit a path');
  assert(priceStep.includes('V '), 'history price line should step between prices');
  assert(buildHistoryPriceStepLine([], nowMs, (m) => m, (p) => p) === '',
    'empty history yields no price line');
  assert(buildHistoryPriceStepLine(
    [{ ms: nowMs, price: NaN }], nowMs, (m) => m, (p) => p) === '',
    'history without valid prices yields no price line');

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
    history: [
      {
        t: new Date(nowMs - 3600000).toISOString(),
        soc: 50,
        power: 0,
        car_connected: true,
        price: 0.20,
      },
      {
        t: new Date(nowMs - 1800000).toISOString(),
        soc: 60,
        power: 3.6,
        car_connected: true,
        price: 0.30,
      },
    ],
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
  assert(
    html.includes('stroke-opacity="0.85"'),
    'timeline should draw the recorded historical price line',
  );

  // Without recorded prices the historical price line is simply absent (no
  // crash, forecast still renders).
  const noPriceState = {
    ...state,
    history: [{
      t: new Date(nowMs - 3600000).toISOString(),
      soc: 50, power: 0, car_connected: true,
    }],
  };
  const htmlNoPrice = buildUnifiedTimeline(
    noPriceState, computeKpis(noPriceState), computePlanKpis(noPriceState),
  );
  assert(htmlNoPrice.includes('ov-timeline-stack'),
    'timeline renders even without recorded prices');

  console.log('chart live soc harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
