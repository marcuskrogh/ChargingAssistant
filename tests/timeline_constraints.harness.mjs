/**
 * Harness: timeline constraints + unified chart rendering.
 * Run via: node tests/timeline_constraints.harness.mjs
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
    computeTimelineConstraints,
    buildUnifiedTimeline,
    combineDateAndTime,
  } = await import(pathToFileURL(join(WWW, 'js/chart-helpers.js')).href);
  const { computeKpis } = await import(pathToFileURL(join(WWW, 'js/kpi-engine.js')).href);
  const { computePlanKpis } = await import(pathToFileURL(join(WWW, 'js/chart-helpers.js')).href);

  const now = new Date();
  now.setHours(6, 0, 0, 0);
  const nowMs = now.getTime();
  const domainStart = nowMs - 3600000;
  const domainEnd = nowMs + 12 * 3600000;

  const day = new Date(nowMs);
  const { away } = computeTimelineConstraints({
    schedules: [{
      enabled: true,
      days: [(day.getDay() + 6) % 7],
      time: '07:00',
      away_start: '08:00',
      away_end: '16:00',
    }],
    schedule_skip_dates: [],
  }, domainStart, domainEnd);

  assert(away.length >= 1, 'away window should be detected on timeline');

  const startMs = combineDateAndTime(day, '08:00');
  assert(!isNaN(startMs), 'combineDateAndTime should parse HH:MM');

  const state = {
    currency: 'kr',
    plugged_in: true,
    car_connected: true,
    car_reachable: true,
    system_enabled: true,
    has_price_entity: true,
    has_soc_sensor: true,
    soc: 55,
    min_soc_pct: 20,
    target_soc_pct: 80,
    horizon: 8,
    update_interval_s: 1800,
    price_forecast: [0.12, 0.11, 0.15, 0.10, 0.09, 0.14, 0.13, 0.11],
    power_forecast: [0, 3.6, 3.6, 0, 0, 3.6, 0, 0],
    soc_forecast: [55, 62, 70, 78, 80, 85, 88, 90],
    price_now: 0.12,
    schedules: [{
      enabled: true,
      days: [(day.getDay() + 6) % 7],
      time: '07:00',
      away_start: '08:00',
      away_end: '16:00',
    }],
    schedule_skip_dates: [],
  };

  const kpis = computeKpis(state);
  const plan = computePlanKpis(state);
  const html = buildUnifiedTimeline(state, kpis, plan);

  assert(html.includes('ovPlotClip'), 'timeline should define plot clip path');
  assert(html.includes('/kWh'), 'timeline should render right-side price axis label');
  assert(html.includes('chart-away') || html.includes('--chart-away'), 'timeline should render away shading');

  console.log('timeline constraints harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
