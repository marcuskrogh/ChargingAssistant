/**
 * Harness: overview today's schedule card (per-occurrence skip + edit links).
 * Run via: node tests/overview_schedule.harness.mjs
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
  return {
    innerHTML: '',
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener() {},
  };
}

function todayDateStr() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

async function main() {
  const { renderOverview } = await import(
    pathToFileURL(join(WWW, 'js/pages/overview.js')).href,
  );

  const today = todayDateStr();
  const depId = 'dep-overview-1';
  const awayId = 'away-overview-1';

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
    horizon: 4,
    update_interval_s: 1800,
    price_forecast: [0.12, 0.11, 0.15, 0.10],
    power_forecast: [0, 3.6, 3.6, 0],
    soc_forecast: [55, 62, 70, 78],
    price_now: 0.12,
    schedules: [
      { id: depId, name: 'Work commute', type: 'departure', enabled: true },
      { id: awayId, name: 'Office hours', type: 'away', enabled: true },
    ],
    schedule_skips: [{ schedule_id: depId, date: today }],
    today_schedule_occurrences: [
      {
        schedule_id: depId,
        date: today,
        type: 'departure',
        time: '07:30',
        target_soc: 85,
      },
      {
        schedule_id: awayId,
        date: today,
        type: 'away',
        away_start: '09:00',
        away_end: '17:00',
      },
    ],
  };

  const conn = {
    async getState() {
      return state;
    },
    async setSmartCharging() {
      return {};
    },
    async skipScheduleOccurrence() {
      return {};
    },
    async resumeScheduleOccurrence() {
      return {};
    },
  };

  const container = createContainer();
  renderOverview(container, state, conn);
  const html = container.innerHTML;

  assert(html.includes('ov-today-schedule'), 'overview should render today schedule card');
  assert(html.includes('ov-today-item'), 'today schedule card should list occurrence items');
  assert(html.includes('Departure'), 'departure occurrence should show type label');
  assert(html.includes('Away'), 'away occurrence should show type label');
  assert(html.includes('07:30'), 'departure occurrence should show time');
  assert(html.includes('85%'), 'departure occurrence should show target SoC');
  assert(html.includes('09:00'), 'away occurrence should show start time');
  assert(html.includes('17:00'), 'away occurrence should show end time');
  assert(html.includes('Skipped'), 'skipped departure should show skipped badge');
  assert(
    html.includes(`data-schedule-id="${depId}"`),
    'skip button should include schedule id data attribute',
  );
  assert(
    html.includes(`data-date="${today}"`),
    'skip button should include today date data attribute',
  );
  assert(
    html.includes(`data-skipped="true"`),
    'skipped occurrence skip button should have data-skipped=true',
  );
  assert(
    html.includes(`data-skipped="false"`),
    'active occurrence skip button should have data-skipped=false',
  );
  assert(
    html.includes('ov-today-edit-btn'),
    'edit control should be an inline button',
  );
  assert(
    html.includes(`data-schedule-id="${depId}"`),
    'edit button should include schedule id data attribute',
  );
  assert(
    !html.includes(`href="#schedule/edit/${depId}`),
    'overview edit should not navigate to schedule page',
  );
  assert(
    !html.includes('btn-toggle-schedule-skip'),
    'bulk skip control should be removed',
  );
  assert(
    !html.includes('Skip schedule for today'),
    'bulk skip label should be removed',
  );

  console.log('overview schedule harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
