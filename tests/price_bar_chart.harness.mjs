/**
 * Regression harness: Price Forecast bar chart history + layout reserve.
 *
 * Run: node tests/price_bar_chart.harness.mjs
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
    buildPriceBarChart,
    PRICE_BAR_CHART_RESERVED_HEIGHT_PX,
    PRICE_BAR_CHART_SVG_HEIGHT,
  } = await import(pathToFileURL(join(WWW, 'js/chart-helpers.js')).href);

  assert(PRICE_BAR_CHART_SVG_HEIGHT === 248, 'SVG height constant should match geometry');
  assert(PRICE_BAR_CHART_RESERVED_HEIGHT_PX < 320,
    'reserved height should be much smaller than the overview timeline default');

  const nowMs = Date.now();
  const dtMs = 1800 * 1000;
  const planStartMs = nowMs - dtMs * 2;

  const state = {
    has_price_entity: true,
    horizon: 48,
    update_interval_s: 1800,
    plot_forecast_hours: 48,
    plot_history_hours: 6,
    plan_start: new Date(planStartMs).toISOString(),
    price_now: 0.55,
    price_forecast: [0.50, 0.52, 0.48, 0.60, 0.70, 0.65],
    power_forecast: [0, 0, 3.6, 3.6, 0, 0],
    history: [
      { t: new Date(nowMs - 4 * 3600000).toISOString(), soc: 60, power: 0, price: 0.40 },
      { t: new Date(nowMs - 2 * 3600000).toISOString(), soc: 62, power: 3.6, price: 0.45 },
      { t: new Date(nowMs - 3600000).toISOString(), soc: 65, power: 0, price: 0.50 },
    ],
  };

  const html = buildPriceBarChart(state, { chartW: 400 });
  assert(html.includes('<rect'), 'chart should render price bars');
  assert(html.includes('NOW'), 'chart should include a NOW marker');
  assert(html.includes('opacity="0.92"'), 'history bars should be drawn with history styling');
  assert(html.includes(`height:${PRICE_BAR_CHART_SVG_HEIGHT}px`),
    'SVG should use the compact fixed height');

  const rectCount = (html.match(/<rect/g) || []).length;
  assert(rectCount >= 5, `expected history + forecast bars (got ${rectCount})`);

  const forecastOnly = buildPriceBarChart({
    ...state,
    history: [],
    plan_start: new Date(nowMs).toISOString(),
    price_forecast: [0.50, 0.52, 0.48],
    power_forecast: [0, 3.6, 0],
  }, { chartW: 320 });
  assert(!forecastOnly.includes('opacity="0.92"'),
    'forecast-only chart should not emit history bar styling');
  assert(forecastOnly.includes('No price data') === false,
    'forecast-only chart should still render');

  console.log('price bar chart harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
