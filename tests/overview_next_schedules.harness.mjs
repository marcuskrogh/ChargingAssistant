/**
 * Overview Away and Departure sections: order, empty state, and next item.
 * Run via: node tests/overview_next_schedules.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assert, createContainer } from './harness/page-container.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function baseState(overrides = {}) {
  return {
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
    horizon: 6,
    update_interval_s: 1800,
    price_forecast: [0.12, 0.11, 0.15, 0.10, 0.09, 0.08],
    power_forecast: [0, 3.6, 3.6, 0, 3.6, 0],
    soc_forecast: [55, 62, 70, 78, 80, 80],
    price_now: 0.12,
    schedules: [],
    ...overrides,
  };
}

function section(html, kind) {
  const start = html.indexOf(`ov-next-section--${kind}`);
  assert(start >= 0, `${kind} section should render`);
  const next = kind === 'away'
    ? html.indexOf('ov-next-section--departure', start)
    : html.indexOf('id="ov-manual-soc-slot"', start);
  return html.slice(start, next === -1 ? undefined : next);
}

function render(renderOverview, state) {
  const container = createContainer();
  renderOverview(container, state, {
    async getState() { return state; },
    async setSmartCharging() { return {}; },
  });
  return container.innerHTML;
}

async function main() {
  const { renderOverview } = await import(
    pathToFileURL(join(WWW, 'js/pages/overview.js')).href
  );
  const { scheduleDayIndex } = await import(
    pathToFileURL(join(WWW, 'js/timeline-constraints.js')).href
  );
  const {
    findNextScheduleItem,
    buildConfigCardHtml,
    newAwayDraft,
    newDepartureDraft,
  } = await import(
    pathToFileURL(join(WWW, 'js/schedule-config-form.js')).href
  ).then(async (form) => {
    const next = await import(
      pathToFileURL(join(WWW, 'js/overview-next-schedules.js')).href
    );
    return { ...form, findNextScheduleItem: next.findNextScheduleItem };
  });

  const empty = render(renderOverview, baseState());
  const hero = empty.indexOf('class="ov-hero');
  const awayAt = empty.indexOf('ov-next-section--away');
  const depAt = empty.indexOf('ov-next-section--departure');
  const planAt = empty.indexOf('Charging Plan');
  const windowsAt = empty.indexOf('ov-plan-summary');
  const sessionAt = empty.indexOf('btn-toggle-session');
  assert(hero >= 0 && hero < awayAt, 'charging car hero stays before Away');
  assert(awayAt < depAt, 'Away section is directly before Departure');
  assert(depAt < planAt, 'charging plan sits below the two sections');
  assert(planAt < windowsAt, 'charging windows sit below the plan');
  assert(windowsAt < sessionAt, 'session card sits below the charging windows');
  assert(empty.includes('id="btn-ov-add-away"'), 'empty Away section still has Add');
  assert(empty.includes('id="btn-ov-add-departure"'), 'empty Departure section still has Add');
  assert((empty.match(/None scheduled/g) || []).length >= 2, 'both sections explain that nothing is configured');
  assert(!empty.includes('id="departure-form"'), 'inline departure editor is gone');
  assert(!empty.includes('btn-edit-departure'), 'overview departure edit control is gone');
  assert(!empty.includes('btn-save-departure'), 'overview departure save control is gone');

  const awayEmpty = section(empty, 'away');
  const depEmpty = section(empty, 'departure');
  assert(!awayEmpty.includes('Delete') && !awayEmpty.includes('Remove'), 'Away summary has no remove');
  assert(!depEmpty.includes('Delete') && !depEmpty.includes('Remove'), 'Departure summary has no remove');
  assert(!awayEmpty.includes('Edit') && !depEmpty.includes('btn-edit'), 'next sections have no edit control');

  const soon = new Date(Date.now() + 90 * 60 * 1000);
  if (soon.getHours() >= 21) {
    soon.setDate(soon.getDate() + 1);
    soon.setHours(8, 15, 0, 0);
  }
  const later = new Date(soon.getTime() + 3 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const soonTime = fmt(soon);
  const laterTime = fmt(later);
  const day = scheduleDayIndex(soon);
  const earlyId = 'dep-early';
  const lateId = 'dep-late';
  const awayId = 'away-next';
  const pastId = 'dep-past';
  const yesterday = new Date(soon);
  yesterday.setDate(yesterday.getDate() - 1);
  const state = baseState({
    schedules: [
      {
        id: pastId,
        type: 'departure',
        enabled: true,
        recurring: false,
        datetime: yesterday.toISOString(),
      },
      {
        id: earlyId,
        type: 'departure',
        enabled: true,
        recurring: true,
        days: [day],
        time: soonTime,
      },
      {
        id: lateId,
        type: 'departure',
        enabled: true,
        recurring: true,
        days: [scheduleDayIndex(later)],
        time: laterTime,
      },
      {
        id: awayId,
        type: 'away',
        enabled: true,
        days: [day],
        away_start: soonTime,
        away_end: laterTime,
      },
      {
        id: 'away-off',
        type: 'away',
        enabled: false,
        days: [day],
        away_start: '00:10',
        away_end: '00:20',
      },
    ],
  });

  const nextDep = findNextScheduleItem(state, 'departure', new Date());
  const nextAway = findNextScheduleItem(state, 'away', new Date());
  assert(nextDep?.schedule_id === earlyId, 'next departure is the soonest future departure');
  assert(nextAway?.schedule_id === awayId, 'next away ignores disabled schedules');

  const skippedNow = new Date(2026, 9, 5, 10, 0, 0);
  const skippedDay = scheduleDayIndex(skippedNow);
  const skippedAway = findNextScheduleItem({
    schedules: [{
      id: 'away-skip',
      type: 'away',
      enabled: true,
      days: [skippedDay],
      away_start: '09:00',
      away_end: '17:00',
    }],
    schedule_skips: [{ schedule_id: 'away-skip', date: '2026-10-05' }],
  }, 'away', skippedNow);
  assert(skippedAway && skippedAway.date !== '2026-10-05', 'a skipped away occurrence is not the next item');

  const filled = render(renderOverview, state);
  const awayBlock = section(filled, 'away');
  const depBlock = section(filled, 'departure');
  assert(awayBlock.includes(soonTime) && awayBlock.includes(laterTime), 'Away shows the next window');
  assert(awayBlock.includes(`href="#schedule/edit/${awayId}"`), 'tapping the next away opens that schedule');
  assert(depBlock.includes(soonTime), 'Departure shows the next scheduled departure');
  assert(depBlock.includes(`href="#schedule/edit/${earlyId}"`), 'tapping the next departure opens that schedule');
  assert(!depBlock.includes(lateId) && !depBlock.includes(pastId), 'Departure summary is only the next item');
  if (laterTime !== soonTime) {
    assert(!depBlock.includes(laterTime), 'later departure is not the summary');
  }

  const addAway = buildConfigCardHtml(newAwayDraft(), false, 80, 20);
  const editAway = buildConfigCardHtml({ ...newAwayDraft(), id: 'x' }, true, 80, 20);
  const addDep = buildConfigCardHtml(newDepartureDraft(), false, 80, 20);
  assert(addAway.includes('sch-config-away-start') && addAway.includes('sch-config-away-end'), 'add away uses the schedule fields');
  assert(addAway.includes('sch-config-dep-at-start'), 'add away includes departure at start');
  assert(!addAway.includes('sch-config-delete'), 'add away has no delete');
  assert(editAway.includes('sch-config-delete'), 'schedule edit still has delete');
  assert(addDep.includes('sch-config-recurring') && addDep.includes('sch-config-datetime'), 'add departure uses the schedule fields');
  assert(addDep.includes('sch-config-custom-target'), 'add departure keeps the optional target');
  assert(!addDep.includes('sch-config-delete'), 'add departure has no delete');

  console.log('overview next schedules harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
