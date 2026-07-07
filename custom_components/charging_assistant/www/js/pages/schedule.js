/**
 * schedule.js
 * Schedules page: 7-day timeline, typed departure/away lists, and config card.
 */

import { scheduleDayIndex, combineDateAndTime } from '../chart-helpers.js';
import { dateStrFromDate, showToast } from '../utils.js';
import { withPreservedScroll } from '../scroll-preserve.js';

// ── Constants ──────────────────────────────────────────────────────────────

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TIMELINE_DAYS = 7;
const DAY_MS = 86400000;

// ── Exported helpers ─────────────────────────────────────────────────────────

export function generateScheduleId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function isScheduleSkipped(scheduleId, dateStr, skips) {
  if (!scheduleId || !Array.isArray(skips)) return false;
  return skips.some((s) => s.schedule_id === scheduleId && s.date === dateStr);
}

function getScheduleOverride(scheduleId, dateStr, overrides) {
  if (!scheduleId || !Array.isArray(overrides)) return null;
  return overrides.find((o) => o.schedule_id === scheduleId && o.date === dateStr) || null;
}

function applyOccurrenceOverride(occurrence, override) {
  if (!override) return occurrence;
  const out = { ...occurrence };
  for (const key of ['time', 'target_soc', 'away_start', 'away_end', 'departure_at_start']) {
    if (key in override) out[key] = override[key];
  }
  return out;
}

/**
 * Expand schedules into concrete occurrences over a date range (client-side).
 * Mirrors backend schedule_occurrences; filters per-schedule skips.
 */
export function expandSchedulesForRange(
  schedules,
  startDate,
  numDays,
  skips = [],
  defaultTargetSoc = 80,
  overrides = [],
) {
  const out = [];
  const start = startDate instanceof Date ? new Date(startDate) : new Date(startDate);
  start.setHours(0, 0, 0, 0);

  for (const raw of schedules || []) {
    if (raw.enabled === false) continue;
    const scheduleId = raw.id || raw.schedule_id || null;
    const schedType = raw.type;

    for (let offset = 0; offset < numDays; offset++) {
      const d = new Date(start.getTime() + offset * DAY_MS);
      const dateStr = dateStrFromDate(d);
      if (scheduleId && isScheduleSkipped(scheduleId, dateStr, skips)) continue;

      const weekday = scheduleDayIndex(d);

      if (!schedType) {
        const days = Array.isArray(raw.days) ? raw.days : [];
        if (!days.includes(weekday)) continue;
        if (raw.away_start && raw.away_end) {
          out.push({
            schedule_id: scheduleId,
            type: 'away',
            date: dateStr,
            away_start: raw.away_start,
            away_end: raw.away_end,
          });
        }
        if (raw.time) {
          out.push({
            schedule_id: scheduleId,
            type: 'departure',
            date: dateStr,
            time: raw.time,
            target_soc: raw.target_soc ?? 80,
          });
        }
        continue;
      }

      if (schedType === 'away') {
        const days = Array.isArray(raw.days) ? raw.days : [];
        if (!days.includes(weekday)) continue;
        const occ = {
          schedule_id: scheduleId,
          type: 'away',
          date: dateStr,
          away_start: raw.away_start || '08:00',
          away_end: raw.away_end || '16:00',
          departure_at_start: raw.departure_at_start === true,
        };
        if (occ.departure_at_start) occ.target_soc = defaultTargetSoc;
        out.push(occ);
        continue;
      }

      if (schedType === 'departure') {
        const recurring = raw.recurring !== false;
        if (recurring) {
          const days = Array.isArray(raw.days) ? raw.days : [];
          if (!days.includes(weekday)) continue;
          out.push({
            schedule_id: scheduleId,
            type: 'departure',
            date: dateStr,
            time: raw.time || '07:00',
          });
        } else {
          const dtStr = raw.datetime || '';
          const depDt = dtStr ? new Date(dtStr) : null;
          if (!depDt || isNaN(depDt.getTime())) continue;
          if (dateStrFromDate(depDt) !== dateStr) continue;
          const occ = {
            schedule_id: scheduleId,
            type: 'departure',
            date: dateStr,
            time: depDt.toLocaleTimeString(undefined, {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            }),
            datetime: dtStr,
          };
          if (raw.target_soc != null) occ.target_soc = raw.target_soc;
          else occ.target_soc = defaultTargetSoc;
          out.push(occ);
        }
      }
    }
  }

  return out.map((occ) => applyOccurrenceOverride(
    occ,
    getScheduleOverride(occ.schedule_id, occ.date, overrides),
  ));
}

function compressDays(days) {
  if (!days || days.length === 0) return '';
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 7) return 'Every day';
  if (sorted.length > 1) {
    let contiguous = true;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] !== sorted[i - 1] + 1) {
        contiguous = false;
        break;
      }
    }
    if (contiguous) {
      return `${DAY_NAMES[sorted[0]]}–${DAY_NAMES[sorted[sorted.length - 1]]}`;
    }
  }
  return sorted.map((d) => DAY_NAMES[d]).join(', ');
}

/**
 * One-line summary for a schedule list item.
 */
export function formatScheduleSummary(sched, defaultTargetSoc = 80) {
  const prefix = sched.enabled === false ? 'Off · ' : '';
  const schedType = sched.type || (sched.away_start && sched.away_end && !sched.time ? 'away' : 'departure');

  if (schedType === 'away') {
    const days = compressDays(sched.days || []);
    const departure = sched.departure_at_start === true ? ' · dep at start' : '';
    return `${prefix}${days} · away ${sched.away_start || '08:00'}–${sched.away_end || '16:00'}${departure}`;
  }

  if (sched.recurring === false && sched.datetime) {
    const dt = new Date(sched.datetime);
    if (!isNaN(dt.getTime())) {
      const datePart = dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const timePart = dt.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      if (sched.target_soc != null) {
        return `${prefix}${datePart} ${timePart} → ${Math.round(sched.target_soc)}%`;
      }
      return `${prefix}${datePart} ${timePart}`;
    }
  }

  const days = compressDays(sched.days || []);
  const time = sched.time || '07:00';
  return `${prefix}${days} · ${time}`;
}

// ── Learned schedule (self-learning model) ──────────────────────────────────

/**
 * One-line status for the learned-schedule card.
 */
export function formatLearnedStatus(learned) {
  if (!learned) return 'Learned schedule is unavailable.';
  if (!learned.available) {
    return 'Set a car plugged-in sensor on the Configuration page to learn your weekly schedule from usage.';
  }
  const model = learned.model;
  const logDays = Math.floor(learned.log?.span_days ?? 0);
  if (!model || model.status === 'no_data') {
    return `Collecting plugged-in data — ${logDays} day${logDays === 1 ? '' : 's'} logged so far.`;
  }
  const needDays = Math.ceil(model.min_days ?? learned.min_days ?? 14);
  const needCov = Math.round(100 * (model.min_coverage ?? learned.min_coverage ?? 0.25));
  if (!model.ready) {
    const days = Math.floor(model.observed_days ?? 0);
    const cov = Math.round(100 * (model.coverage ?? 0));
    return `Learning your weekly pattern — ${days} of ${needDays} days observed · ${cov}% of the week covered (needs ${needCov}%).`;
  }
  const trained = model.trained_at ? new Date(model.trained_at) : null;
  const when = trained && !isNaN(trained.getTime())
    ? trained.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : '';
  const days = Math.round(model.observed_days ?? 0);
  return `Ready — trained ${when} from ${days} days of data · retrains nightly.`;
}

// Locked learner grid: 15-minute wall-clock slots (00:00, 00:15, ...).
// Mirrors PRESENCE_SLOT_MINUTES / PRESENCE_SLOTS_PER_DAY in const.py.
const LEARNED_SLOT_MINUTES = 15;
const LEARNED_SLOTS_PER_DAY = 96;

/**
 * 7×96 away-probability heatmap for the learned week.
 * Sequential single-hue ramp on the away-blue timeline token; the darker the
 * cell, the more likely the car is plugged in at home.
 */
export function buildLearnedHeatmapHtml(model) {
  const probs = Array.isArray(model?.p_away) ? model.p_away : [];
  const slotsPerDay = LEARNED_SLOTS_PER_DAY;
  if (probs.length !== 7 * slotsPerDay) return '';
  const slotMinutes = LEARNED_SLOT_MINUTES;

  const rows = DAY_NAMES.map((dayName, day) => {
    const cells = [];
    for (let s = 0; s < slotsPerDay; s++) {
      const p = Math.max(0, Math.min(1, Number(probs[day * slotsPerDay + s]) || 0));
      const alpha = (0.04 + 0.86 * p).toFixed(3);
      const startMin = s * slotMinutes;
      const endMin = startMin + slotMinutes;
      const fmt = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      cells.push(`<div class="sch-heatmap__cell" style="background:rgba(118,146,214,${alpha})"
        title="${dayName} ${fmt(startMin)}–${fmt(endMin)} · away ${Math.round(p * 100)}%"></div>`);
    }
    return `
      <div class="sch-heatmap__row">
        <span class="sch-heatmap__day">${dayName}</span>
        <div class="sch-heatmap__cells">${cells.join('')}</div>
      </div>`;
  }).join('');

  const ticks = [0, 6, 12, 18, 24].map((h) => {
    const pct = (h / 24) * 100;
    let transform = 'translateX(-50%)';
    if (h === 0) transform = 'translateX(0)';
    else if (h === 24) transform = 'translateX(-100%)';
    return `<span class="sch-timeline__axis-tick" style="left:${pct}%;transform:${transform}">${String(h % 24).padStart(2, '0')}:00</span>`;
  }).join('');

  return `
    <div class="sch-heatmap" role="img" aria-label="Learned weekly away-probability heatmap">
      <div class="sch-heatmap__axis-row">
        <span class="sch-heatmap__day"></span>
        <div class="sch-timeline__axis sch-heatmap__axis">${ticks}</div>
      </div>
      ${rows}
      <div class="sch-heatmap__legend">
        <span>Plugged in</span>
        <span class="sch-heatmap__ramp" aria-hidden="true"></span>
        <span>Away</span>
      </div>
    </div>`;
}

// ── Time helpers ───────────────────────────────────────────────────────────

function parseTimeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return 0;
  const [h, m] = hhmm.split(':').map((v) => parseInt(v, 10));
  if (isNaN(h) || isNaN(m)) return 0;
  return h * 60 + m;
}

function minutesToPercent(minutes) {
  return Math.max(0, Math.min(100, (minutes / 1440) * 100));
}

function toDatetimeLocalValue(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(val) {
  if (!val) return '';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '';
  return d.toISOString();
}

function defaultDatetimeLocal() {
  return toDatetimeLocalValue(new Date().toISOString());
}

// ── Timeline ─────────────────────────────────────────────────────────────────

// Hour marks shown as labels on the shared time axis.
const AXIS_HOURS = [0, 6, 12, 18, 24];

function dayLabel(date) {
  const dow = DAY_NAMES[scheduleDayIndex(date)];
  return `<span class="sch-timeline__day-dow">${dow}</span><span class="sch-timeline__day-num">${date.getDate()}</span>`;
}

function buildAxisHtml() {
  const ticks = AXIS_HOURS.map((h) => {
    const pct = (h / 24) * 100;
    let transform = 'translateX(-50%)';
    if (h === 0) transform = 'translateX(0)';
    else if (h === 24) transform = 'translateX(-100%)';
    const label = `${String(h % 24).padStart(2, '0')}:00`;
    return `<span class="sch-timeline__axis-tick" style="left:${pct}%;transform:${transform}">${label}</span>`;
  }).join('');
  return `
    <div class="sch-timeline__axis-row">
      <div class="sch-timeline__axis-spacer"></div>
      <div class="sch-timeline__axis">${ticks}</div>
    </div>`;
}

function buildTimelineHtml(schedules, skips, defaultTargetSoc = 80, overrides = []) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = dateStrFromDate(today);
  const occurrences = expandSchedulesForRange(
    schedules, today, TIMELINE_DAYS, skips, defaultTargetSoc, overrides,
  );

  const byDate = new Map();
  for (let i = 0; i < TIMELINE_DAYS; i++) {
    const d = new Date(today.getTime() + i * DAY_MS);
    byDate.set(dateStrFromDate(d), { date: d, away: [], departures: [] });
  }

  for (const occ of occurrences) {
    const bucket = byDate.get(occ.date);
    if (!bucket) continue;
    if (occ.type === 'away') {
      bucket.away.push(occ);
      if (occ.departure_at_start) {
        bucket.departures.push({
          schedule_id: occ.schedule_id,
          type: 'departure',
          date: occ.date,
          time: occ.away_start,
          target_soc: occ.target_soc ?? defaultTargetSoc,
        });
      }
    } else if (occ.type === 'departure') {
      bucket.departures.push(occ);
    }
  }

  const now = new Date();
  const nowPct = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;

  const dayRows = [...byDate.values()].map(({ date, away, departures }) => {
    const dateStr = dateStrFromDate(date);
    const isToday = dateStr === todayStr;

    const awayBands = away.map((occ) => {
      const startMin = parseTimeToMinutes(occ.away_start);
      let endMin = parseTimeToMinutes(occ.away_end);
      if (endMin <= startMin) endMin += 1440;
      const left = minutesToPercent(startMin);
      const width = Math.min(100 - left, minutesToPercent(endMin - startMin));
      const sid = occ.schedule_id || '';
      const showLabel = width >= 16;
      const inner = showLabel
        ? `<span class="sch-timeline__away-label">${occ.away_start}–${occ.away_end}</span>`
        : '';
      return `<button type="button" class="sch-timeline__away-band"
        style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%"
        data-schedule-id="${sid}" title="Away ${occ.away_start}–${occ.away_end}"
        aria-label="Edit away schedule ${occ.away_start} to ${occ.away_end}">${inner}</button>`;
    }).join('');

    const depMarkers = departures.map((occ) => {
      const left = minutesToPercent(parseTimeToMinutes(occ.time));
      const soc = Math.round(occ.target_soc ?? defaultTargetSoc);
      const sid = occ.schedule_id || '';
      const flagSide = left > 78 ? ' sch-timeline__dep-marker--flip' : '';
      return `<button type="button" class="sch-timeline__dep-marker${flagSide}"
        style="left:${left.toFixed(2)}%"
        data-schedule-id="${sid}" title="Departure ${occ.time} → ${soc}%"
        aria-label="Edit departure at ${occ.time} targeting ${soc} percent">
        <span class="sch-timeline__dep-flag">
          <span class="sch-timeline__dep-time">${occ.time}</span>
          <span class="sch-timeline__dep-soc">${soc}%</span>
        </span>
      </button>`;
    }).join('');

    const nowLine = isToday
      ? `<div class="sch-timeline__now" style="left:${nowPct.toFixed(2)}%" aria-hidden="true"></div>`
      : '';
    const todayClass = isToday ? ' sch-timeline__day--today' : '';

    return `
      <div class="sch-timeline__day${todayClass}" data-date="${dateStr}">
        <div class="sch-timeline__day-label">${dayLabel(date)}</div>
        <div class="sch-timeline__day-track">
          ${nowLine}
          ${awayBands}
          ${depMarkers}
        </div>
      </div>`;
  }).join('');

  return `
    <div class="sch-timeline" role="region" aria-label="7-day schedule timeline">
      <div class="sch-timeline__head">
        <span class="sch-timeline__heading">7-day overview</span>
        <div class="sch-timeline__legend">
          <span class="sch-timeline__legend-item"><span class="sch-timeline__legend-swatch sch-timeline__legend-swatch--away"></span>Away</span>
          <span class="sch-timeline__legend-item"><span class="sch-timeline__legend-swatch sch-timeline__legend-swatch--dep"></span>Departure</span>
          <span class="sch-timeline__legend-item"><span class="sch-timeline__legend-swatch sch-timeline__legend-swatch--now"></span>Now</span>
        </div>
      </div>
      ${buildAxisHtml()}
      <div class="sch-timeline__days">${dayRows}</div>
    </div>`;
}

// ── List items ───────────────────────────────────────────────────────────────

function scheduleListItemHtml(sched, defaultTargetSoc = 80) {
  const sid = sched.id || sched.schedule_id || '';
  const disabled = sched.enabled === false ? ' sch-list-item--disabled' : '';
  const typeLabel = sched.type === 'away' ? 'Away' : 'Departure';
  return `
    <button type="button" class="sch-list-item card card--clickable${disabled}"
      data-schedule-id="${sid}">
      <span class="sch-list-item__type">${typeLabel}</span>
      <span class="sch-list-item__summary">${formatScheduleSummary(sched, defaultTargetSoc)}</span>
    </button>`;
}

function schedulesByType(schedules, type) {
  return (schedules || []).filter((s) => {
    if (s.type === type) return true;
    if (s.type) return false;
    if (type === 'away') return Boolean(s.away_start && s.away_end);
    return Boolean(s.time);
  });
}

// ── Config card ──────────────────────────────────────────────────────────────

function dayCheckboxesHtml(prefix, selectedDays) {
  const days = Array.isArray(selectedDays) ? selectedDays : [];
  return DAY_NAMES.map((name, d) =>
    `<label class="sch-config__day">
      <input type="checkbox" class="${prefix}-day" data-day="${d}" ${days.includes(d) ? 'checked' : ''}>
      <span>${name}</span>
    </label>`,
  ).join('');
}

function buildConfigCardHtml(draft, isEdit, defaultTargetSoc = 80, defaultMinSoc = 20) {
  const isAway = draft.type === 'away';
  const title = isEdit
    ? (isAway ? 'Edit away schedule' : 'Edit departure')
    : (isAway ? 'Add away schedule' : 'Add departure');

  const enabledRow = `
    <label class="sch-config__toggle">
      <input type="checkbox" class="sch-config-enabled" ${draft.enabled !== false ? 'checked' : ''}>
      <span>Enabled</span>
    </label>`;

  let body = '';
  if (isAway) {
    const depAtStart = draft.departure_at_start === true;
    body = `
      <div class="sch-config__days">${dayCheckboxesHtml('sch-config', draft.days || [])}</div>
      <div class="form-group">
        <label class="form-label">Away from</label>
        <input type="time" class="form-input sch-config-away-start" value="${draft.away_start || '08:00'}">
      </div>
      <div class="form-group">
        <label class="form-label">Away until</label>
        <input type="time" class="form-input sch-config-away-end" value="${draft.away_end || '16:00'}">
      </div>
      <label class="sch-config__toggle">
        <input type="checkbox" class="sch-config-dep-at-start" ${depAtStart ? 'checked' : ''}>
        <span>Departure at start</span>
      </label>
      <p class="sch-config__help">Checked: the optimizer treats the away start as a departure and
        plans charging toward your configured target SoC (${defaultTargetSoc}%) when possible.
        Unchecked: the optimizer plans for at least your configured minimum SoC (${defaultMinSoc}%)
        at the away start when possible.</p>`;
  } else {
    const recurring = draft.recurring !== false;
    const hasCustomTarget = draft.target_soc != null;
    body = `
      <label class="sch-config__toggle">
        <input type="checkbox" class="sch-config-recurring" ${recurring ? 'checked' : ''}>
        <span>Recurring</span>
      </label>
      <div class="sch-config__recurring-fields" style="display:${recurring ? 'block' : 'none'}">
        <div class="sch-config__days">${dayCheckboxesHtml('sch-config', draft.days || [0, 1, 2, 3, 4])}</div>
        <div class="form-group">
          <label class="form-label">Departure time</label>
          <input type="time" class="form-input sch-config-time" value="${draft.time || '07:00'}">
        </div>
        <p class="sch-config__help">Uses your configured target SoC (${defaultTargetSoc}%).</p>
      </div>
      <div class="sch-config__oneoff-fields" style="display:${recurring ? 'none' : 'block'}">
        <div class="form-group">
          <label class="form-label">Departure date &amp; time</label>
          <input type="datetime-local" class="form-input sch-config-datetime"
            value="${toDatetimeLocalValue(draft.datetime) || defaultDatetimeLocal()}">
        </div>
        <details class="sch-config__oneoff-target"${hasCustomTarget ? ' open' : ''}>
          <summary>Target SoC for this trip (optional)</summary>
          <p class="sch-config__help">By default this departure uses your configured target SoC
            (${defaultTargetSoc}%). Override only for trips that need a different charge level.</p>
          <label class="sch-config__toggle">
            <input type="checkbox" class="sch-config-custom-target" ${hasCustomTarget ? 'checked' : ''}>
            <span>Use a custom target SoC</span>
          </label>
          <div class="sch-config__custom-target-fields" style="display:${hasCustomTarget ? 'block' : 'none'}">
            <div class="form-group">
              <label class="form-label">Target SoC %</label>
              <input type="number" class="form-input sch-config-soc" min="0" max="100" step="1"
                value="${draft.target_soc ?? defaultTargetSoc}">
            </div>
          </div>
        </details>
      </div>`;
  }

  const deleteBtn = isEdit
    ? `<button type="button" class="btn-danger btn-sm sch-config-delete">Delete</button>`
    : '';

  return `
    <div class="sch-config-overlay" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="sch-config-card card">
        <div class="card-header">
          <span class="card-title">${title}</span>
          <button type="button" class="btn-icon sch-config-close" aria-label="Close">×</button>
        </div>
        <div class="card-body sch-config__body">
          ${enabledRow}
          ${body}
        </div>
        <div class="sch-config__actions">
          ${deleteBtn}
          <div class="sch-config__actions-right">
            <button type="button" class="btn-secondary sch-config-cancel">Cancel</button>
            <button type="button" class="btn-primary sch-config-save">Save</button>
          </div>
        </div>
      </div>
    </div>`;
}

function formatOccurrenceDateLabel(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  const dow = DAY_FULL[scheduleDayIndex(d)];
  return `${dow} ${d.getDate()} ${d.toLocaleString(undefined, { month: 'short' })}`;
}

function buildOccurrenceConfigCardHtml(draft, occurrenceDate, defaultTargetSoc = 80, defaultMinSoc = 20) {
  const dateLabel = formatOccurrenceDateLabel(occurrenceDate);
  const isAway = draft.type === 'away';
  const title = isAway
    ? `Edit today&rsquo;s away window`
    : `Edit today&rsquo;s departure`;

  let body = '';
  if (isAway) {
    const depAtStart = draft.departure_at_start === true;
    body = `
      <p class="sch-config__help">Changes apply only on <strong>${dateLabel}</strong>.
        Your weekly away schedule is unchanged.</p>
      <div class="form-group">
        <label class="form-label">Away from</label>
        <input type="time" class="form-input sch-config-away-start" value="${draft.away_start || '08:00'}">
      </div>
      <div class="form-group">
        <label class="form-label">Away until</label>
        <input type="time" class="form-input sch-config-away-end" value="${draft.away_end || '16:00'}">
      </div>
      <label class="sch-config__toggle">
        <input type="checkbox" class="sch-config-dep-at-start" ${depAtStart ? 'checked' : ''}>
        <span>Departure at start</span>
      </label>
      <p class="sch-config__help">Checked: plan charging toward your configured target SoC
        (${defaultTargetSoc}%) at away start. Unchecked: plan for at least your minimum SoC
        (${defaultMinSoc}%) at away start.</p>`;
  } else {
    const hasCustomTarget = draft.target_soc != null;
    body = `
      <p class="sch-config__help">Changes apply only on <strong>${dateLabel}</strong>.
        Your weekly departure schedule is unchanged.</p>
      <div class="form-group">
        <label class="form-label">Departure time</label>
        <input type="time" class="form-input sch-config-time" value="${draft.time || '07:00'}">
      </div>
      <details class="sch-config__oneoff-target"${hasCustomTarget ? ' open' : ''}>
        <summary>Target SoC for today (optional)</summary>
        <p class="sch-config__help">By default this departure uses your configured target SoC
          (${defaultTargetSoc}%). Override only when today needs a different charge level.</p>
        <label class="sch-config__toggle">
          <input type="checkbox" class="sch-config-custom-target" ${hasCustomTarget ? 'checked' : ''}>
          <span>Use a custom target SoC</span>
        </label>
        <div class="sch-config__custom-target-fields" style="display:${hasCustomTarget ? 'block' : 'none'}">
          <div class="form-group">
            <label class="form-label">Target SoC %</label>
            <input type="number" class="form-input sch-config-soc" min="0" max="100" step="1"
              value="${draft.target_soc ?? defaultTargetSoc}">
          </div>
        </div>
      </details>`;
  }

  const resetBtn = draft.has_override
    ? `<button type="button" class="btn-danger btn-sm sch-config-reset-occurrence">Reset to weekly schedule</button>`
    : '';
  const weeklyLink = `<a class="btn-secondary btn-sm sch-config-edit-weekly"
    href="#schedule/edit/${draft.id}">Edit weekly schedule</a>`;

  return `
    <div class="sch-config-overlay sch-config-overlay--occurrence" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="sch-config-card card">
        <div class="card-header">
          <span class="card-title">${title}</span>
          <button type="button" class="btn-icon sch-config-close" aria-label="Close">×</button>
        </div>
        <div class="card-body sch-config__body">
          ${body}
        </div>
        <div class="sch-config__actions">
          ${resetBtn}
          ${weeklyLink}
          <div class="sch-config__actions-right">
            <button type="button" class="btn-secondary sch-config-cancel">Cancel</button>
            <button type="button" class="btn-primary sch-config-save">Save</button>
          </div>
        </div>
      </div>
    </div>`;
}

function collectDraftFromCard(cardEl, draft, defaultTargetSoc = 80) {
  const enabled = cardEl.querySelector('.sch-config-enabled')?.checked ?? true;
  const out = { ...draft, enabled };

  if (draft.type === 'away') {
    const days = [];
    cardEl.querySelectorAll('.sch-config-day:checked').forEach((cb) => {
      days.push(parseInt(cb.dataset.day, 10));
    });
    out.days = days;
    out.away_start = cardEl.querySelector('.sch-config-away-start')?.value || '08:00';
    out.away_end = cardEl.querySelector('.sch-config-away-end')?.value || '16:00';
    out.departure_at_start = cardEl.querySelector('.sch-config-dep-at-start')?.checked ?? false;
    delete out.target_soc;
    return out;
  }

  const recurring = cardEl.querySelector('.sch-config-recurring')?.checked ?? true;
  out.recurring = recurring;
  delete out.target_soc;

  if (recurring) {
    const days = [];
    cardEl.querySelectorAll('.sch-config-day:checked').forEach((cb) => {
      days.push(parseInt(cb.dataset.day, 10));
    });
    out.days = days;
    out.time = cardEl.querySelector('.sch-config-time')?.value || '07:00';
    delete out.datetime;
  } else {
    const dtLocal = cardEl.querySelector('.sch-config-datetime')?.value || '';
    out.datetime = fromDatetimeLocalValue(dtLocal);
    delete out.days;
    delete out.time;
    const customTarget = cardEl.querySelector('.sch-config-custom-target')?.checked ?? false;
    if (customTarget) {
      const soc = parseFloat(cardEl.querySelector('.sch-config-soc')?.value ?? defaultTargetSoc);
      out.target_soc = isNaN(soc) ? defaultTargetSoc : soc;
    }
  }

  return out;
}

function validateDraft(draft) {
  if (draft.type === 'away') {
    if (!draft.days || draft.days.length === 0) return 'Select at least one weekday.';
    if (!draft.away_start || !draft.away_end) return 'Away start and end times are required.';
    return null;
  }

  if (draft.recurring !== false) {
    if (!draft.days || draft.days.length === 0) return 'Select at least one weekday.';
    if (!draft.time) return 'Departure time is required.';
  } else {
    if (!draft.datetime) return 'Departure date and time are required.';
    if (isNaN(new Date(draft.datetime).getTime())) return 'Invalid departure date and time.';
    if (draft.target_soc != null) {
      const soc = draft.target_soc;
      if (soc < 0 || soc > 100) return 'Target SoC must be between 0 and 100.';
    }
  }

  return null;
}

function collectOccurrenceDraftFromCard(cardEl, draft, defaultTargetSoc = 80) {
  const out = { ...draft };

  if (draft.type === 'away') {
    out.away_start = cardEl.querySelector('.sch-config-away-start')?.value || '08:00';
    out.away_end = cardEl.querySelector('.sch-config-away-end')?.value || '16:00';
    out.departure_at_start = cardEl.querySelector('.sch-config-dep-at-start')?.checked ?? false;
    delete out.target_soc;
    return out;
  }

  out.time = cardEl.querySelector('.sch-config-time')?.value || '07:00';
  const customTarget = cardEl.querySelector('.sch-config-custom-target')?.checked ?? false;
  if (customTarget) {
    const soc = parseFloat(cardEl.querySelector('.sch-config-soc')?.value ?? defaultTargetSoc);
    out.target_soc = isNaN(soc) ? defaultTargetSoc : soc;
  } else {
    delete out.target_soc;
  }
  return out;
}

function validateOccurrenceDraft(draft) {
  if (draft.type === 'away') {
    if (!draft.away_start || !draft.away_end) return 'Away start and end times are required.';
    return null;
  }
  if (!draft.time) return 'Departure time is required.';
  if (draft.target_soc != null) {
    const soc = draft.target_soc;
    if (soc < 0 || soc > 100) return 'Target SoC must be between 0 and 100.';
  }
  return null;
}

function buildOccurrenceOverridePayload(template, draft, occurrenceDate, defaultTargetSoc) {
  const scheduleId = template.id || template.schedule_id;
  const override = { schedule_id: scheduleId, date: occurrenceDate };

  if (template.type === 'away') {
    const templateStart = template.away_start || '08:00';
    const templateEnd = template.away_end || '16:00';
    const templateDepAtStart = template.departure_at_start === true;
    if (draft.away_start !== templateStart) override.away_start = draft.away_start;
    if (draft.away_end !== templateEnd) override.away_end = draft.away_end;
    if (draft.departure_at_start !== templateDepAtStart) {
      override.departure_at_start = draft.departure_at_start;
    }
  } else if (template.recurring === false) {
    const templateTime = draft._template_time;
    const templateTarget = draft._template_target_soc;
    if (draft.time !== templateTime) override.time = draft.time;
    if (draft.target_soc != null && draft.target_soc !== templateTarget) {
      override.target_soc = draft.target_soc;
    }
  } else {
    const templateTime = template.time || '07:00';
    if (draft.time !== templateTime) override.time = draft.time;
    if (draft.target_soc != null && draft.target_soc !== defaultTargetSoc) {
      override.target_soc = draft.target_soc;
    }
  }

  if (Object.keys(override).length <= 2) {
    return null;
  }
  return override;
}

function buildOccurrenceDraft(template, occurrence, override) {
  const draft = {
    id: template.id || template.schedule_id,
    type: template.type,
    occurrence_date: occurrence.date,
    has_override: Boolean(override),
  };

  if (template.type === 'away') {
    draft.away_start = occurrence.away_start || template.away_start || '08:00';
    draft.away_end = occurrence.away_end || template.away_end || '16:00';
    draft.departure_at_start = occurrence.departure_at_start === true;
  } else {
    draft.time = occurrence.time || template.time || '07:00';
    if (occurrence.target_soc != null) draft.target_soc = occurrence.target_soc;
    draft._template_time = template.recurring === false
      ? occurrence.time
      : (template.time || '07:00');
    draft._template_target_soc = template.recurring === false
      ? (template.target_soc ?? null)
      : null;
    draft.recurring = template.recurring;
  }

  return draft;
}

function newDepartureDraft() {
  return {
    id: generateScheduleId(),
    type: 'departure',
    enabled: true,
    recurring: false,
    datetime: new Date().toISOString(),
  };
}

function newAwayDraft() {
  return {
    id: generateScheduleId(),
    type: 'away',
    enabled: true,
    days: [0, 1, 2, 3, 4],
    away_start: '08:00',
    away_end: '16:00',
  };
}

// ── Main render ────────────────────────────────────────────────────────────

export async function renderSchedule(container, state, conn, options = {}) {
  const { editScheduleId = null, editOccurrenceDate = null } = options;
  container.innerHTML = `<div class="loading">Loading schedules...</div>`;

  let schedules = [];
  let scheduleSkips = [];
  let scheduleOverrides = [];
  let learned = null;
  let defaultTargetSoc = 80;
  let defaultMinSoc = 20;

  try {
    schedules = (await conn.getSchedules()) || [];
    const panelState = await conn.getState();
    if (panelState) {
      if (Array.isArray(panelState.schedule_skips)) {
        scheduleSkips = panelState.schedule_skips;
      }
      if (Array.isArray(panelState.schedule_overrides)) {
        scheduleOverrides = panelState.schedule_overrides;
      }
      if (panelState.target_soc_pct != null) {
        defaultTargetSoc = panelState.target_soc_pct;
      }
      if (panelState.min_soc_pct != null) {
        defaultMinSoc = panelState.min_soc_pct;
      }
    }
    if (!scheduleSkips.length && typeof conn.getScheduleSkips === 'function') {
      const skipsResult = await conn.getScheduleSkips();
      if (Array.isArray(skipsResult)) scheduleSkips = skipsResult;
    }
    if (typeof conn.getLearnedSchedule === 'function') {
      learned = await conn.getLearnedSchedule();
    }
  } catch (e) {
    console.warn('[schedule] load failed:', e);
  }

  let configOpen = false;
  let configDraft = null;
  let configIsEdit = false;
  let configOccurrenceDate = null;
  let learnedOpen = false;

  function findSchedule(id) {
    return schedules.find((s) => s.id === id || s.schedule_id === id);
  }

  function openConfig(draft, isEdit) {
    configOpen = true;
    configDraft = { ...draft };
    configIsEdit = isEdit;
    configOccurrenceDate = null;
    redraw();
  }

  function openOccurrenceConfig(scheduleId, date) {
    const template = findSchedule(scheduleId);
    if (!template) return;
    const start = new Date(`${date}T12:00:00`);
    const occs = expandSchedulesForRange(
      schedules, start, 1, scheduleSkips, defaultTargetSoc, scheduleOverrides,
    );
    const occurrence = occs.find(
      (o) => (o.schedule_id === scheduleId) && o.date === date,
    );
    if (!occurrence) {
      showToast('No occurrence on this date.', 'error');
      return;
    }
    const override = getScheduleOverride(scheduleId, date, scheduleOverrides);
    configOpen = true;
    configDraft = buildOccurrenceDraft(template, occurrence, override);
    configIsEdit = true;
    configOccurrenceDate = date;
    redraw();
  }

  function closeConfig() {
    configOpen = false;
    configDraft = null;
    configIsEdit = false;
    configOccurrenceDate = null;
    redraw();
  }

  function openScheduleById(id) {
    const sch = findSchedule(id);
    if (sch) openConfig(sch, true);
  }

  function wireConfigCard() {
    const overlay = container.querySelector('.sch-config-overlay');
    if (!overlay || !configDraft) return;

    overlay.querySelector('.sch-config-close')?.addEventListener('click', closeConfig);
    overlay.querySelector('.sch-config-cancel')?.addEventListener('click', closeConfig);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeConfig();
    });

    const recurringToggle = overlay.querySelector('.sch-config-recurring');
    const recurringFields = overlay.querySelector('.sch-config__recurring-fields');
    const oneoffFields = overlay.querySelector('.sch-config__oneoff-fields');
    if (recurringToggle && recurringFields && oneoffFields) {
      recurringToggle.addEventListener('change', () => {
        const on = recurringToggle.checked;
        recurringFields.style.display = on ? 'block' : 'none';
        oneoffFields.style.display = on ? 'none' : 'block';
      });
    }

    const customTargetToggle = overlay.querySelector('.sch-config-custom-target');
    const customTargetFields = overlay.querySelector('.sch-config__custom-target-fields');
    if (customTargetToggle && customTargetFields) {
      customTargetToggle.addEventListener('change', () => {
        customTargetFields.style.display = customTargetToggle.checked ? 'block' : 'none';
      });
    }

    overlay.querySelector('.sch-config-delete')?.addEventListener('click', async () => {
      if (configOccurrenceDate) return;
      const id = configDraft.id;
      schedules = schedules.filter((s) => s.id !== id && s.schedule_id !== id);
      closeConfig();
      try {
        await conn.saveSchedules(schedules);
        showToast('Schedule deleted.');
      } catch {
        showToast('Failed to delete schedule.', 'error');
      }
      redraw();
    });

    overlay.querySelector('.sch-config-reset-occurrence')?.addEventListener('click', async () => {
      if (!configOccurrenceDate || !configDraft?.id) return;
      const btn = overlay.querySelector('.sch-config-reset-occurrence');
      if (btn) btn.disabled = true;
      try {
        const result = await conn.clearScheduleOccurrenceOverride(
          configDraft.id,
          configOccurrenceDate,
        );
        if (result == null) throw new Error('clear failed');
        scheduleOverrides = scheduleOverrides.filter(
          (o) => !(o.schedule_id === configDraft.id && o.date === configOccurrenceDate),
        );
        showToast('Today reset to weekly schedule.');
        closeConfig();
        redraw();
      } catch {
        showToast('Failed to reset today.', 'error');
        if (btn) btn.disabled = false;
      }
    });

    overlay.querySelector('.sch-config-save')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;

      if (configOccurrenceDate) {
        const template = findSchedule(configDraft.id);
        if (!template) return;
        const draft = collectOccurrenceDraftFromCard(overlay, configDraft, defaultTargetSoc);
        const err = validateOccurrenceDraft(draft);
        if (err) {
          showToast(err, 'error');
          return;
        }
        const override = buildOccurrenceOverridePayload(
          template, draft, configOccurrenceDate, defaultTargetSoc,
        );
        btn.disabled = true;
        try {
          if (override) {
            const result = await conn.setScheduleOccurrenceOverride(override);
            if (result == null) throw new Error('save failed');
            const idx = scheduleOverrides.findIndex(
              (o) => o.schedule_id === override.schedule_id && o.date === override.date,
            );
            if (idx >= 0) scheduleOverrides[idx] = override;
            else scheduleOverrides.push(override);
            showToast('Today\'s schedule saved.');
          } else if (draft.has_override) {
            const result = await conn.clearScheduleOccurrenceOverride(
              configDraft.id,
              configOccurrenceDate,
            );
            if (result == null) throw new Error('clear failed');
            scheduleOverrides = scheduleOverrides.filter(
              (o) => !(o.schedule_id === configDraft.id && o.date === configOccurrenceDate),
            );
            showToast('Today reset to weekly schedule.');
          } else {
            showToast('No changes to save.');
          }
          closeConfig();
        } catch {
          showToast('Failed to save today\'s schedule.', 'error');
        } finally {
          btn.disabled = false;
        }
        redraw();
        return;
      }

      const draft = collectDraftFromCard(overlay, configDraft, defaultTargetSoc);
      const err = validateDraft(draft);
      if (err) {
        showToast(err, 'error');
        return;
      }

      const idx = schedules.findIndex((s) => s.id === draft.id || s.schedule_id === draft.id);
      if (idx >= 0) schedules[idx] = draft;
      else schedules.push(draft);

      btn.disabled = true;
      try {
        await conn.saveSchedules(schedules);
        showToast('Schedule saved.');
        closeConfig();
      } catch {
        showToast('Failed to save schedule.', 'error');
      } finally {
        btn.disabled = false;
      }
      redraw();
    });
  }

  function buildLearnedOverlayHtml() {
    const model = learned?.model;
    const suggestions = Array.isArray(learned?.suggestions) ? learned.suggestions : [];

    const suggList = suggestions.length
      ? suggestions.map((sugg, i) => {
          const typeLabel = sugg.type === 'away' ? 'Away' : 'Departure';
          const conf = Number.isFinite(sugg.confidence)
            ? `<span class="sch-learned__conf" title="Model confidence">${Math.round(sugg.confidence * 100)}%</span>`
            : '';
          return `
            <label class="sch-learned__sugg">
              <input type="checkbox" class="sch-learned-sugg-check" data-index="${i}" checked>
              <span class="sch-list-item__type">${typeLabel}</span>
              <span class="sch-list-item__summary">${formatScheduleSummary(sugg)}</span>
              ${conf}
            </label>`;
        }).join('')
      : '<p class="sch-section__empty">No clear weekly pattern found yet — the model has no slots above the away threshold.</p>';

    return `
      <div class="sch-config-overlay sch-learned-overlay" role="dialog" aria-modal="true" aria-label="Suggested weekly schedule">
        <div class="sch-config-card card">
          <div class="card-header">
            <span class="card-title">Suggested weekly schedule</span>
            <button type="button" class="btn-icon sch-learned-close" aria-label="Close">×</button>
          </div>
          <div class="card-body sch-config__body">
            ${buildLearnedHeatmapHtml(model)}
            <p class="sch-learned__hint">Suggestions are added alongside your existing schedules — you can edit or delete them afterwards.</p>
            <div class="sch-learned__suggs">${suggList}</div>
          </div>
          <div class="sch-config__actions">
            <button type="button" class="btn-secondary btn-sm sch-learned-retrain">Retrain now</button>
            <div class="sch-config__actions-right">
              <button type="button" class="btn-secondary sch-learned-cancel">Cancel</button>
              <button type="button" class="btn-primary sch-learned-apply" ${suggestions.length ? '' : 'disabled'}>Apply selected</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  function closeLearned() {
    learnedOpen = false;
    redraw();
  }

  function wireLearnedOverlay() {
    const overlay = container.querySelector('.sch-learned-overlay');
    if (!overlay) return;

    overlay.querySelector('.sch-learned-close')?.addEventListener('click', closeLearned);
    overlay.querySelector('.sch-learned-cancel')?.addEventListener('click', closeLearned);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeLearned();
    });

    overlay.querySelector('.sch-learned-retrain')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Training…';
      const result = typeof conn.trainScheduleModel === 'function'
        ? await conn.trainScheduleModel()
        : null;
      if (result) {
        learned = result;
        showToast('Schedule model retrained.');
      } else {
        showToast('Failed to retrain the schedule model.', 'error');
      }
      redraw();
    });

    overlay.querySelector('.sch-learned-apply')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const suggestions = Array.isArray(learned?.suggestions) ? learned.suggestions : [];
      const chosen = [];
      overlay.querySelectorAll('.sch-learned-sugg-check').forEach((cb) => {
        if (!cb.checked) return;
        const sugg = suggestions[parseInt(cb.dataset.index, 10)];
        if (!sugg) return;
        // The confidence score is preview metadata, not schedule config.
        const { confidence, ...entry } = sugg;
        chosen.push({ ...entry, id: generateScheduleId() });
      });
      if (!chosen.length) {
        showToast('Select at least one suggestion to apply.', 'error');
        return;
      }
      schedules = schedules.concat(chosen);
      btn.disabled = true;
      try {
        await conn.saveSchedules(schedules);
        showToast(`Applied ${chosen.length} suggested schedule${chosen.length === 1 ? '' : 's'}.`);
        learnedOpen = false;
      } catch {
        showToast('Failed to apply suggestions.', 'error');
      } finally {
        btn.disabled = false;
      }
      redraw();
    });
  }

  function wireTimelineClicks() {
    container.querySelectorAll(
      '.sch-timeline__away-band, .sch-timeline__dep-marker',
    ).forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.scheduleId;
        if (id) openScheduleById(id);
      });
    });
  }

  function wireListClicks() {
    container.querySelectorAll('.sch-list-item').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.scheduleId;
        if (id) openScheduleById(id);
      });
    });
  }

  function skipsEqual(a, b) {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }

  function patchTimeline() {
    const timeline = container.querySelector('.sch-timeline');
    if (!timeline) {
      redraw();
      return;
    }
    withPreservedScroll(container, () => {
      const wrap = document.createElement('div');
      wrap.innerHTML = buildTimelineHtml(
        schedules, scheduleSkips, defaultTargetSoc, scheduleOverrides,
      );
      const fresh = wrap.firstElementChild;
      if (fresh) {
        timeline.replaceWith(fresh);
        wireTimelineClicks();
      }
    });
  }

  function redraw() {
    const departures = schedulesByType(schedules, 'departure');
    const aways = schedulesByType(schedules, 'away');

    const depList = departures.length
      ? departures.map((s) => scheduleListItemHtml(s, defaultTargetSoc)).join('')
      : '<p class="sch-section__empty">No departure schedules yet.</p>';

    const awayList = aways.length
      ? aways.map((s) => scheduleListItemHtml(s, defaultTargetSoc)).join('')
      : '<p class="sch-section__empty">No away schedules yet.</p>';

    const configHtml = configOpen && configDraft
      ? (configOccurrenceDate
        ? buildOccurrenceConfigCardHtml(
          configDraft, configOccurrenceDate, defaultTargetSoc, defaultMinSoc,
        )
        : buildConfigCardHtml(configDraft, configIsEdit, defaultTargetSoc, defaultMinSoc))
      : '';

    const learnedReady = Boolean(learned?.model?.ready);
    const learnedHtml = learnedOpen ? buildLearnedOverlayHtml() : '';

    container.innerHTML = `
      <header class="sch-page-header">
        <h2 class="sch-page-title">Schedules</h2>
      </header>

      ${buildTimelineHtml(schedules, scheduleSkips, defaultTargetSoc, scheduleOverrides)}

      <section class="sch-section">
        <div class="sch-section__head">
          <h3 class="sch-section__title">Departures</h3>
          <button type="button" class="btn-secondary btn-sm" id="btn-add-departure">Add departure</button>
        </div>
        <div class="sch-list">${depList}</div>
      </section>

      <section class="sch-section">
        <div class="sch-section__head">
          <h3 class="sch-section__title">Away</h3>
          <button type="button" class="btn-secondary btn-sm" id="btn-add-away">Add away</button>
        </div>
        <div class="sch-list">${awayList}</div>
      </section>

      <section class="sch-section sch-learned">
        <div class="sch-section__head">
          <h3 class="sch-section__title">Learned schedule</h3>
          <button type="button" class="btn-secondary btn-sm" id="btn-suggest-schedule" ${learnedReady ? '' : 'disabled'}>Suggest schedule</button>
        </div>
        <p class="sch-learned__status">${formatLearnedStatus(learned)}</p>
      </section>

      ${configHtml}
      ${learnedHtml}
    `;

    container.querySelector('#btn-add-departure')?.addEventListener('click', () => {
      openConfig(newDepartureDraft(), false);
    });

    container.querySelector('#btn-add-away')?.addEventListener('click', () => {
      openConfig(newAwayDraft(), false);
    });

    container.querySelector('#btn-suggest-schedule')?.addEventListener('click', () => {
      learnedOpen = true;
      redraw();
    });

    wireTimelineClicks();
    wireListClicks();
    wireConfigCard();
    wireLearnedOverlay();
  }

  redraw();

  if (editScheduleId && editOccurrenceDate) {
    openOccurrenceConfig(editScheduleId, editOccurrenceDate);
  } else if (editScheduleId) {
    const sch = findSchedule(editScheduleId);
    if (sch) openConfig(sch, true);
  }

  // ── Background state refresh (poll / hass updates) ────────────────────────
  // The schedule list/overlay are managed entirely from local state fetched
  // once at mount; without this, the panel would fall back to a full
  // destroy-and-remount of the page on every background refresh, which closes
  // any open add/edit overlay and discards the in-progress draft. Only the
  // skip markers on the timeline come from coordinator state, so patch those
  // in place and skip the refresh entirely while an overlay is open.
  return {
    update(newState) {
      if (configOpen || learnedOpen) return;
      let changed = false;
      if (Array.isArray(newState?.schedule_skips)
        && !skipsEqual(scheduleSkips, newState.schedule_skips)) {
        scheduleSkips = newState.schedule_skips;
        changed = true;
      }
      if (Array.isArray(newState?.schedule_overrides)
        && !skipsEqual(scheduleOverrides, newState.schedule_overrides)) {
        scheduleOverrides = newState.schedule_overrides;
        changed = true;
      }
      if (!changed) return;
      patchTimeline();
    },
  };
}
