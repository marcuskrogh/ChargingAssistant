/**
 * schedule-occurrence-edit.js — shared today-scoped schedule occurrence editor.
 */

import { scheduleDayIndex } from './timeline-constraints.js';
import { showToast } from './utils.js';

const DAY_FULL = [
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
];

const OVERLAY_SLOT_ID = 'occurrence-edit-overlay-slot';

export function getScheduleOverride(scheduleId, dateStr, overrides) {
  if (!scheduleId || !Array.isArray(overrides)) return null;
  return overrides.find((o) => o.schedule_id === scheduleId && o.date === dateStr) || null;
}

function formatOccurrenceDateLabel(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  const dow = DAY_FULL[scheduleDayIndex(d)];
  return `${dow} ${d.getDate()} ${d.toLocaleString(undefined, { month: 'short' })}`;
}

export function buildOccurrenceDraft(template, occurrence, override) {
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

export function buildOccurrenceOverridePayload(template, draft, occurrenceDate, defaultTargetSoc) {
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

  if (Object.keys(override).length <= 2) return null;
  return override;
}

export function collectOccurrenceDraftFromCard(cardEl, draft, defaultTargetSoc = 80) {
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

export function validateOccurrenceDraft(draft) {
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

export function buildOccurrenceConfigCardHtml(
  draft,
  occurrenceDate,
  defaultTargetSoc = 80,
  defaultMinSoc = 20,
  { showWeeklyLink = true } = {},
) {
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
  const weeklyLink = showWeeklyLink
    ? `<a class="btn-secondary btn-sm sch-config-edit-weekly"
        href="#schedule/edit/${draft.id}">Edit weekly schedule</a>`
    : '';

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

export function isOccurrenceEditOpen(container) {
  return Boolean(container?.querySelector(`#${OVERLAY_SLOT_ID}`));
}

export function closeOccurrenceEditOverlay(container) {
  container?.querySelector(`#${OVERLAY_SLOT_ID}`)?.remove();
}

function wireOccurrenceEditOverlay(slot, {
  draft,
  occurrenceDate,
  template,
  conn,
  defaultTargetSoc,
  scheduleOverrides,
  onClose,
  onOverridesChanged,
}) {
  const overlay = slot.querySelector('.sch-config-overlay');
  if (!overlay) return;

  const close = () => {
    onClose?.();
  };

  overlay.querySelector('.sch-config-close')?.addEventListener('click', close);
  overlay.querySelector('.sch-config-cancel')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  const customTargetToggle = overlay.querySelector('.sch-config-custom-target');
  const customTargetFields = overlay.querySelector('.sch-config__custom-target-fields');
  if (customTargetToggle && customTargetFields) {
    customTargetToggle.addEventListener('change', () => {
      customTargetFields.style.display = customTargetToggle.checked ? 'block' : 'none';
    });
  }

  overlay.querySelector('.sch-config-reset-occurrence')?.addEventListener('click', async () => {
    const btn = overlay.querySelector('.sch-config-reset-occurrence');
    if (btn) btn.disabled = true;
    try {
      const result = await conn.clearScheduleOccurrenceOverride(draft.id, occurrenceDate);
      if (result == null) throw new Error('clear failed');
      const nextOverrides = scheduleOverrides.filter(
        (o) => !(o.schedule_id === draft.id && o.date === occurrenceDate),
      );
      onOverridesChanged?.(nextOverrides);
      showToast('Today reset to weekly schedule.');
      close();
    } catch {
      showToast('Failed to reset today.', 'error');
      if (btn) btn.disabled = false;
    }
  });

  overlay.querySelector('.sch-config-save')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const nextDraft = collectOccurrenceDraftFromCard(overlay, draft, defaultTargetSoc);
    const err = validateOccurrenceDraft(nextDraft);
    if (err) {
      showToast(err, 'error');
      return;
    }
    const override = buildOccurrenceOverridePayload(
      template, nextDraft, occurrenceDate, defaultTargetSoc,
    );
    btn.disabled = true;
    try {
      let nextOverrides = [...scheduleOverrides];
      if (override) {
        const result = await conn.setScheduleOccurrenceOverride(override);
        if (result == null) throw new Error('save failed');
        const idx = nextOverrides.findIndex(
          (o) => o.schedule_id === override.schedule_id && o.date === override.date,
        );
        if (idx >= 0) nextOverrides[idx] = override;
        else nextOverrides.push(override);
        showToast('Today\'s schedule saved.');
      } else if (nextDraft.has_override) {
        const result = await conn.clearScheduleOccurrenceOverride(draft.id, occurrenceDate);
        if (result == null) throw new Error('clear failed');
        nextOverrides = nextOverrides.filter(
          (o) => !(o.schedule_id === draft.id && o.date === occurrenceDate),
        );
        showToast('Today reset to weekly schedule.');
      } else {
        showToast('No changes to save.');
        btn.disabled = false;
        return;
      }
      onOverridesChanged?.(nextOverrides);
      close();
    } catch {
      showToast('Failed to save today\'s schedule.', 'error');
      btn.disabled = false;
    }
  });
}

/**
 * Open a today-scoped occurrence editor overlay on the given container.
 */
export function openOccurrenceEditOverlay(container, {
  state,
  conn,
  scheduleId,
  date,
  onOverridesChanged,
  showWeeklyLink = true,
}) {
  if (!container || !scheduleId || !date) return false;

  const schedules = Array.isArray(state?.schedules) ? state.schedules : [];
  const template = schedules.find((s) => (s.id || s.schedule_id) === scheduleId);
  if (!template) {
    showToast('Schedule not found.', 'error');
    return false;
  }

  const occurrence = (Array.isArray(state.today_schedule_occurrences)
    ? state.today_schedule_occurrences
    : []).find((o) => o.schedule_id === scheduleId && (o.date || date) === date);
  if (!occurrence) {
    showToast('No occurrence on this date.', 'error');
    return false;
  }

  closeOccurrenceEditOverlay(container);

  const scheduleOverrides = Array.isArray(state.schedule_overrides)
    ? [...state.schedule_overrides]
    : [];
  const override = getScheduleOverride(scheduleId, date, scheduleOverrides);
  const draft = buildOccurrenceDraft(template, occurrence, override);
  const defaultTargetSoc = state.target_soc_pct ?? 80;
  const defaultMinSoc = state.min_soc_pct ?? 20;

  const slot = document.createElement('div');
  slot.id = OVERLAY_SLOT_ID;
  slot.innerHTML = buildOccurrenceConfigCardHtml(
    draft, date, defaultTargetSoc, defaultMinSoc, { showWeeklyLink },
  );
  container.appendChild(slot);

  wireOccurrenceEditOverlay(slot, {
    draft,
    occurrenceDate: date,
    template,
    conn,
    defaultTargetSoc,
    scheduleOverrides,
    onClose: () => closeOccurrenceEditOverlay(container),
    onOverridesChanged: (nextOverrides) => {
      state.schedule_overrides = nextOverrides;
      onOverridesChanged?.(nextOverrides);
    },
  });
  return true;
}
