/**
 * Harness: learned-schedule section on the schedules page.
 * Run via: node tests/learned_schedule.harness.mjs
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
    querySelector(sel) {
      const m = this.innerHTML.match(new RegExp(`class="[^"]*${sel.replace('.', '')}[^"]*"`));
      return m ? { addEventListener: () => {} } : null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener() {},
  };
}

// Locked learner grid: 15-min slots, 96/day, 672/week.
const SLOTS_PER_DAY = 96;
const SLOTS_PER_WEEK = 7 * SLOTS_PER_DAY;

function readyLearnedPayload() {
  const pAway = new Array(SLOTS_PER_WEEK).fill(0.05);
  for (let day = 0; day < 5; day++) {
    for (let s = 8 * 4; s < 16 * 4; s++) pAway[day * SLOTS_PER_DAY + s] = 0.92; // 08:00–16:00
  }
  return {
    available: true,
    model: {
      ready: true,
      status: 'ready',
      trained_at: '2026-06-30T02:15:00+00:00',
      slots_per_day: SLOTS_PER_DAY,
      observed_days: 28,
      coverage: 0.97,
      p_away: pAway,
      confidence: new Array(SLOTS_PER_WEEK).fill(0.85),
    },
    suggestions: [
      {
        type: 'departure', enabled: true, recurring: true,
        days: [0, 1, 2, 3, 4], time: '08:00', target_soc: 80,
        source: 'learned', confidence: 0.85,
      },
      {
        type: 'away', enabled: true, days: [0, 1, 2, 3, 4],
        away_start: '08:00', away_end: '16:00',
        source: 'learned', confidence: 0.85,
      },
    ],
    log: { events: 1200, span_days: 30.5 },
    min_days: 14,
    min_coverage: 0.25,
  };
}

async function main() {
  const {
    buildLearnedHeatmapHtml,
    formatLearnedStatus,
    renderSchedule,
  } = await import(pathToFileURL(join(WWW, 'js/pages/schedule.js')).href);

  // ── formatLearnedStatus ────────────────────────────────────────────────
  assert(
    formatLearnedStatus(null).includes('unavailable'),
    'null payload should read as unavailable',
  );
  assert(
    formatLearnedStatus({ available: false }).includes('Configuration'),
    'missing sensor should point at the Configuration page',
  );
  const collecting = formatLearnedStatus({
    available: true,
    model: {
      ready: false, status: 'collecting',
      observed_days: 6.4, coverage: 0.4, min_days: 14, min_coverage: 0.25,
    },
    log: { events: 300, span_days: 6.4 },
  });
  assert(collecting.includes('6 of 14 days'), `collecting status should show progress: ${collecting}`);
  const noData = formatLearnedStatus({
    available: true,
    model: null,
    log: { events: 2, span_days: 0.2 },
  });
  assert(noData.includes('Collecting'), `no-data status should read as collecting: ${noData}`);
  const ready = formatLearnedStatus(readyLearnedPayload());
  assert(ready.includes('Ready'), `ready status should say Ready: ${ready}`);
  assert(ready.includes('28 days'), `ready status should include data span: ${ready}`);

  // ── buildLearnedHeatmapHtml ────────────────────────────────────────────
  const heatmap = buildLearnedHeatmapHtml(readyLearnedPayload().model);
  assert(heatmap.includes('sch-heatmap'), 'heatmap should render');
  const rowCount = (heatmap.match(/sch-heatmap__row/g) || []).length;
  assert(rowCount === 7, `heatmap should have 7 day rows, got ${rowCount}`);
  const cellCount = (heatmap.match(/class="sch-heatmap__cell"/g) || []).length;
  assert(cellCount === SLOTS_PER_WEEK, `heatmap should have ${SLOTS_PER_WEEK} cells, got ${cellCount}`);
  assert(heatmap.includes('Mon 08:00–08:15 · away 92%'), 'heatmap cells should carry 15-min tooltips');
  assert(heatmap.includes('Plugged in'), 'heatmap should include the ramp legend');
  assert(buildLearnedHeatmapHtml({ p_away: [0.5, 0.5] }) === '', 'wrong-length model should render nothing');
  // The grid is locked: a legacy 30-min (336-slot) model must not render.
  assert(
    buildLearnedHeatmapHtml({ p_away: new Array(336).fill(0.5), slots_per_day: 48 }) === '',
    'legacy 30-min-grid model should render nothing',
  );
  assert(buildLearnedHeatmapHtml(null) === '', 'missing model should render nothing');

  // ── renderSchedule integration ─────────────────────────────────────────
  const baseConn = {
    async getSchedules() { return []; },
    async getState() { return { schedule_skips: [] }; },
    async saveSchedules() { return {}; },
  };

  // Without getLearnedSchedule on the connection the page must still render.
  const bare = createContainer();
  await renderSchedule(bare, {}, baseConn);
  assert(bare.innerHTML.includes('Learned schedule'), 'learned section should render without conn support');
  assert(bare.innerHTML.includes('disabled'), 'suggest button should be disabled without a model');

  // With a ready model the suggest button is enabled and status says Ready.
  const container = createContainer();
  await renderSchedule(container, {}, {
    ...baseConn,
    async getLearnedSchedule() { return readyLearnedPayload(); },
  });
  assert(container.innerHTML.includes('btn-suggest-schedule'), 'suggest button should render');
  assert(container.innerHTML.includes('Ready —'), 'ready status should be shown');
  assert(
    !container.innerHTML.match(/id="btn-suggest-schedule"[^>]*disabled/),
    'suggest button should be enabled with a ready model',
  );

  console.log('learned schedule harness: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
