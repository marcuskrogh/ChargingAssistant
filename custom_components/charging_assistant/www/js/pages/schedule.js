/**
 * schedule.js
 * Schedules page: 7-day timeline, typed departure/away lists, and config card.
 */

import { scheduleDayIndex, DAY_NAMES } from '../timeline-constraints.js';
import { dateStrFromDate, showToast } from '../utils.js';
import { withPreservedScroll } from '../scroll-preserve.js';
import {
  buildConfigCardHtml,
  collectDraftFromCard,
  generateScheduleId,
  newAwayDraft,
  newDepartureDraft,
  validateDraft,
  wireScheduleConfigFields,
} from '../schedule-config-form.js';
import { expandSchedulesForRange } from '../schedule-expand.js';
import {
  buildOccurrenceConfigCardHtml,
  buildOccurrenceDraft,
  buildOccurrenceOverridePayload,
  collectOccurrenceDraftFromCard,
  getScheduleOverride,
  validateOccurrenceDraft,
} from '../schedule-occurrence-edit.js';

export { expandSchedulesForRange, generateScheduleId };

// ── Constants ──────────────────────────────────────────────────────────────

const TIMELINE_DAYS = 7;
const DAY_MS = 86400000;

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

function parseTimeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return 0;
  const [h, m] = hhmm.split(':').map((v) => parseInt(v, 10));
  if (isNaN(h) || isNaN(m)) return 0;
  return h * 60 + m;
}

function minutesToPercent(minutes) {
  return Math.max(0, Math.min(100, (minutes / 1440) * 100));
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

    wireScheduleConfigFields(overlay);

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
