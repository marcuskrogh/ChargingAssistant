/**
 * Harness: schedule page helpers + timeline constraints for typed schedules.
 * Run via: node tests/schedule_page.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function createContainer() {
  const listeners = new Map();
  return {
    innerHTML: '',
    querySelector(sel) {
      const m = this.innerHTML.match(new RegExp(`class="[^"]*${sel.replace('.', '')}[^"]*"`));
      return m ? { addEventListener: () => {} } : null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener(type, fn) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
  };
}

async function main() {
  const {
    expandSchedulesForRange,
    formatScheduleSummary,
    generateScheduleId,
    renderSchedule,
  } = await import(pathToFileURL(join(WWW, 'js/pages/schedule.js')).href);

  const { computeTimelineConstraints, scheduleDayIndex } = await import(
    pathToFileURL(join(WWW, 'js/chart-helpers.js')).href,
  );

  assert(typeof generateScheduleId() === 'string', 'generateScheduleId returns string');
  assert(generateScheduleId().length >= 8, 'generateScheduleId has reasonable length');

  const depId = 'dep-1';
  const awayId = 'away-1';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const weekday = scheduleDayIndex(today);

  const schedules = [
    {
      id: depId,
      type: 'departure',
      enabled: true,
      recurring: true,
      days: [weekday],
      time: '07:30',
      target_soc: 85,
    },
    {
      id: awayId,
      type: 'away',
      enabled: true,
      days: [weekday],
      away_start: '09:00',
      away_end: '17:00',
    },
  ];

  const occurrences = expandSchedulesForRange(schedules, today, 1, []);
  assert(
    occurrences.some((o) => o.type === 'departure' && o.schedule_id === depId),
    'expandSchedulesForRange should include departure occurrence',
  );
  assert(
    occurrences.some((o) => o.type === 'away' && o.schedule_id === awayId),
    'expandSchedulesForRange should include away occurrence',
  );

  const depSummary = formatScheduleSummary(schedules[0]);
  assert(!depSummary.includes('85%'), 'recurring departure summary should not include per-schedule target');
  assert(depSummary.includes('07:30'), 'formatScheduleSummary should include departure time');

  const awaySummary = formatScheduleSummary(schedules[1]);
  assert(awaySummary.includes('away'), 'formatScheduleSummary should label away schedules');
  assert(awaySummary.includes('09:00'), 'formatScheduleSummary should include away start');

  const domainStart = today.getTime();
  const domainEnd = domainStart + 24 * 3600000;
  const { away, departures } = computeTimelineConstraints(
    { schedules, schedule_skips: [], target_soc_pct: 85 },
    domainStart,
    domainEnd,
  );

  assert(away.length >= 1, 'computeTimelineConstraints should produce away band');
  assert(away[0].scheduleId === awayId, 'away entry should include scheduleId');
  assert(departures.length >= 1, 'computeTimelineConstraints should produce departure marker');
  assert(departures[0].scheduleId === depId, 'departure entry should include scheduleId');
  assert(
    departures[0].label.includes('85%'),
    'departure label should include target SoC for typed schedule',
  );

  const skipped = computeTimelineConstraints(
    {
      schedules,
      schedule_skips: [{ schedule_id: depId, date: [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, '0'),
        String(today.getDate()).padStart(2, '0'),
      ].join('-') }],
    },
    domainStart,
    domainEnd,
  );
  assert(
    !skipped.departures.some((d) => d.scheduleId === depId),
    'per-schedule skip should suppress departure marker',
  );
  assert(
    skipped.away.some((a) => a.scheduleId === awayId),
    'per-schedule skip should not affect other schedules',
  );

  // ── Away schedules with a departure at the window start ───────────────
  const awayDep = {
    id: 'away-dep-1',
    type: 'away',
    enabled: true,
    days: [weekday],
    away_start: '09:00',
    away_end: '17:00',
    departure_at_start: true,
  };

  const awayDepSummary = formatScheduleSummary(awayDep);
  assert(awayDepSummary.includes('dep at start'), 'away summary should show departure-at-start when flagged');
  assert(!formatScheduleSummary(schedules[1]).includes('dep at start'), 'plain away summary should not show a departure');

  const awayDepOccs = expandSchedulesForRange([awayDep], today, 1, [], 80);
  assert(awayDepOccs.length === 1, 'flagged away schedule should expand to one occurrence');
  assert(awayDepOccs[0].departure_at_start === true, 'away occurrence should carry departure_at_start');
  assert(awayDepOccs[0].target_soc === 80, 'away occurrence should use configured default target');
  const plainAwayOccs = expandSchedulesForRange([schedules[1]], today, 1, []);
  assert(plainAwayOccs[0].departure_at_start === false, 'plain away occurrence should not flag a departure');

  const awayDepConstraints = computeTimelineConstraints(
    { schedules: [awayDep], schedule_skips: [], target_soc_pct: 80 },
    domainStart,
    domainEnd,
  );
  assert(
    awayDepConstraints.departures.some((d) => d.scheduleId === 'away-dep-1'),
    'flagged away schedule should produce a departure marker at its start',
  );
  const plainAwayConstraints = computeTimelineConstraints(
    { schedules: [schedules[1]], schedule_skips: [] },
    domainStart,
    domainEnd,
  );
  assert(
    plainAwayConstraints.departures.length === 0,
    'plain away schedule should not produce a departure marker',
  );

  const container = createContainer();
  const conn = {
    async getSchedules() {
      return schedules;
    },
    async getState() {
      return { schedule_skips: [] };
    },
    async saveSchedules() {
      return {};
    },
  };

  await renderSchedule(container, {}, conn);
  assert(container.innerHTML.includes('sch-timeline'), 'renderSchedule should include timeline');
  assert(container.innerHTML.includes('sch-list'), 'renderSchedule should include schedule lists');
  assert(container.innerHTML.includes('Add departure'), 'renderSchedule should include add buttons');
  assert(!container.innerHTML.includes('Skip schedule for today'), 'skip-today card should be removed');

  console.log('schedule page harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
