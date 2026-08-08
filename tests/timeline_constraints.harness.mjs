/**
 * Harness: timeline constraints + unified chart rendering.
 * Run via: node tests/timeline_constraints.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assert } from './harness/assert.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

async function main() {
  const {
    computeTimelineConstraints,
    buildUnifiedTimeline,
    combineDateAndTime,
    scheduleDayIndex,
  } = await import(pathToFileURL(join(WWW, 'js/chart-helpers.js')).href);
  const { computeKpis } = await import(pathToFileURL(join(WWW, 'js/kpi-engine.js')).href);
  const { computePlanKpis } = await import(pathToFileURL(join(WWW, 'js/chart-helpers.js')).href);

  const now = new Date();
  now.setHours(6, 0, 0, 0);
  const nowMs = now.getTime();
  const domainStart = nowMs - 3600000;
  const domainEnd = nowMs + 12 * 3600000;

  const day = new Date(nowMs);
  const weekday = scheduleDayIndex(day);

  // Typed schedules: separate departure and away entries.
  const typedSchedules = [
    {
      id: 'dep-timeline-1',
      type: 'departure',
      enabled: true,
      recurring: true,
      days: [weekday],
      time: '07:00',
      target_soc: 85,
    },
    {
      id: 'away-timeline-1',
      type: 'away',
      enabled: true,
      days: [weekday],
      away_start: '08:00',
      away_end: '16:00',
    },
  ];

  const typed = computeTimelineConstraints({
    schedules: typedSchedules,
    schedule_skips: [],
    target_soc_pct: 85,
  }, domainStart, domainEnd);

  assert(typed.away.length >= 1, 'typed away window should be detected on timeline');
  assert(typed.away[0].scheduleId === 'away-timeline-1', 'typed away should carry scheduleId');
  assert(typed.departures.length >= 1, 'typed departure marker should be detected');
  assert(typed.departures[0].scheduleId === 'dep-timeline-1', 'typed departure should carry scheduleId');
  assert(typed.departures[0].label.includes('85%'), 'recurring departure should use configured target SoC');

  const dateStr = [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-');
  const withOverride = computeTimelineConstraints({
    schedules: typedSchedules,
    schedule_skips: [],
    schedule_overrides: [{
      schedule_id: 'away-timeline-1',
      date: dateStr,
      away_start: '10:00',
      away_end: '14:00',
    }, {
      schedule_id: 'dep-timeline-1',
      date: dateStr,
      time: '09:30',
      target_soc: 92,
    }],
    target_soc_pct: 85,
  }, domainStart, domainEnd);

  assert(withOverride.away.length >= 1, 'override away window should be detected');
  const awayStart = new Date(withOverride.away[0].startMs);
  assert(awayStart.getHours() === 10, 'override should shift away start to 10:00');
  assert(
    withOverride.departures.some((d) => d.label.includes('09:30') || d.label.includes('9:30')),
    'override should shift departure time',
  );
  assert(
    withOverride.departures.some((d) => d.label.includes('92%')),
    'override should apply custom target SoC',
  );

  // Legacy combined row still supported.
  const legacy = computeTimelineConstraints({
    schedules: [{
      enabled: true,
      days: [weekday],
      time: '07:00',
      away_start: '08:00',
      away_end: '16:00',
    }],
    schedule_skip_dates: [],
  }, domainStart, domainEnd);

  assert(legacy.away.length >= 1, 'legacy away window should be detected on timeline');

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
    schedules: [
      ...typedSchedules,
      // Full-day away on today so shading overlaps the live forecast domain.
      {
        id: 'away-timeline-all-day',
        type: 'away',
        enabled: true,
        days: [weekday],
        away_start: '00:00',
        away_end: '23:59',
      },
    ],
    schedule_skips: [],
  };

  const kpis = computeKpis(state);
  const plan = computePlanKpis(state);
  const html = buildUnifiedTimeline(state, kpis, plan);

  assert(html.includes('ov-timeline-stack'), 'timeline should render stacked price + SoC plots');
  assert(html.includes('ovPriceClip'), 'price plot should define clip path');
  assert(html.includes('ovSocClip'), 'SoC plot should define clip path');
  assert(html.includes('/kWh'), 'timeline should render price axis label');
  assert(html.includes('chart-away-band'), 'timeline should render away band rects');
  assert(
    html.includes('var(--chart-away)') && html.includes('var(--chart-away-stroke)'),
    'away bands should use high-contrast chart-away tokens (not near-invisible #3a3f48)',
  );
  assert(
    !html.includes('#3a3f48'),
    'away bands must not fall back to the old near-invisible #3a3f48 fill',
  );
  assert(
    (html.match(/chart-away-band/g) || []).length >= 2,
    'away bands should appear in both price and SoC plots',
  );
  assert(
    (html.match(/chart-charging-highlight/g) || []).length >= 2,
    'charging bands should appear in both price and SoC plots',
  );

  console.log('timeline constraints harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
