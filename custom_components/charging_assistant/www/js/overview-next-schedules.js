/**
 * Overview Away and Departure sections.
 *
 * Each section shows the next upcoming configured item, or an empty line, plus
 * Add. Edit and remove stay on the schedule page.
 */
import { expandSchedulesForRange } from './schedule-expand.js';

const LOOKAHEAD_DAYS = 35;
const EMPTY_NONE = 'None scheduled';
const EMPTY_UPCOMING = 'Nothing coming up';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function scheduleKind(sched) {
  if (sched.type === 'away' || sched.type === 'departure') return sched.type;
  if (sched.away_start && sched.away_end && !sched.time) return 'away';
  if (sched.time || sched.datetime) return 'departure';
  return null;
}

function parseLocalDateTime(dateStr, timeStr) {
  if (!dateStr || !timeStr) return NaN;
  const [y, m, d] = dateStr.split('-').map((part) => parseInt(part, 10));
  const [hh, mm] = timeStr.split(':').map((part) => parseInt(part, 10));
  if ([y, m, d, hh, mm].some((n) => Number.isNaN(n))) return NaN;
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

function occurrenceStartMs(occ) {
  if (occ.type === 'away') return parseLocalDateTime(occ.date, occ.away_start);
  if (occ.time) return parseLocalDateTime(occ.date, occ.time);
  const parsed = Date.parse(occ.datetime || '');
  return Number.isNaN(parsed) ? NaN : parsed;
}

function occurrenceEndMs(occ) {
  if (occ.type !== 'away') return occurrenceStartMs(occ);
  const start = occurrenceStartMs(occ);
  let end = parseLocalDateTime(occ.date, occ.away_end);
  if (!Number.isNaN(start) && !Number.isNaN(end) && end <= start) end += 86400000;
  return end;
}

function weekdayShort(dateStr) {
  const [y, m, d] = String(dateStr || '').split('-').map((part) => parseInt(part, 10));
  if ([y, m, d].some((n) => Number.isNaN(n))) return '';
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short' });
}

/**
 * Next enabled occurrence of `kind` that has not ended yet.
 * @returns {object|null}
 */
export function findNextScheduleItem(state, kind, now = new Date()) {
  const enabled = (state?.schedules || []).filter(
    (sched) => sched.enabled !== false && scheduleKind(sched) === kind,
  );
  if (!enabled.length) return null;

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const occurrences = expandSchedulesForRange(
    enabled,
    start,
    LOOKAHEAD_DAYS,
    state.schedule_skips || [],
    state.target_soc_pct ?? 80,
    state.schedule_overrides || [],
  ).filter((occ) => occ.type === kind);

  const nowMs = now.getTime();
  const upcoming = occurrences
    .map((occ) => ({ occ, startMs: occurrenceStartMs(occ), endMs: occurrenceEndMs(occ) }))
    .filter((row) => Number.isFinite(row.endMs) && row.endMs > nowMs)
    .sort((a, b) => a.startMs - b.startMs);
  return upcoming[0]?.occ || null;
}

export function formatNextItemSummary(occ) {
  const day = weekdayShort(occ.date);
  if (occ.type === 'away') {
    return `${day} ${occ.away_start || '—'}–${occ.away_end || '—'}`.trim();
  }
  const time = occ.time || '—';
  const soc = occ.target_soc != null ? ` → ${Math.round(occ.target_soc)}%` : '';
  return `${day} ${time}${soc}`.trim();
}

function sectionHtml(kind, state, now) {
  const title = kind === 'away' ? 'Away' : 'Departure';
  const addId = kind === 'away' ? 'btn-ov-add-away' : 'btn-ov-add-departure';
  const addLabel = kind === 'away' ? 'Add away' : 'Add departure';
  const configured = (state?.schedules || []).some(
    (sched) => sched.enabled !== false && scheduleKind(sched) === kind,
  );
  const next = findNextScheduleItem(state, kind, now);

  let body;
  if (next) {
    const sid = next.schedule_id || '';
    const summary = escapeHtml(formatNextItemSummary(next));
    body = `
      <a class="sch-list-item card card--clickable ov-next-item"
         href="#schedule/edit/${escapeHtml(sid)}"
         data-schedule-id="${escapeHtml(sid)}"
         data-date="${escapeHtml(next.date || '')}">
        <span class="sch-list-item__summary">${summary}</span>
      </a>`;
  } else {
    const empty = configured ? EMPTY_UPCOMING : EMPTY_NONE;
    body = `<p class="sch-section__empty">${empty}</p>`;
  }

  return `
    <section class="sch-section ov-next-section ov-next-section--${kind}" data-next-kind="${kind}">
      <div class="sch-section__head">
        <h3 class="sch-section__title">${title}</h3>
        <button type="button" class="btn-secondary btn-sm" id="${addId}" aria-label="${addLabel}">Add</button>
      </div>
      ${body}
    </section>`;
}

export function buildNextScheduleSectionsHtml(state, now = new Date()) {
  return `
    <div class="ov-next-schedules">
      ${sectionHtml('away', state, now)}
      ${sectionHtml('departure', state, now)}
    </div>`;
}
