/**
 * Shared schedule add/edit card.
 *
 * The Schedules page and the Overview Add popup both use this form so there
 * is one configuration model. Callers own persistence, delete, and navigation.
 */
import { DAY_NAMES } from './timeline-constraints.js';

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

function dayCheckboxesHtml(prefix, selectedDays) {
  const days = Array.isArray(selectedDays) ? selectedDays : [];
  return DAY_NAMES.map((name, d) =>
    `<label class="sch-config__day">
      <input type="checkbox" class="${prefix}-day" data-day="${d}" ${days.includes(d) ? 'checked' : ''}>
      <span>${name}</span>
    </label>`,
  ).join('');
}

/**
 * @param {object} draft
 * @param {boolean} isEdit - edit cards include Delete; add cards do not
 */
export function buildConfigCardHtml(draft, isEdit, defaultTargetSoc = 80, defaultMinSoc = 20) {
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

export function collectDraftFromCard(cardEl, draft, defaultTargetSoc = 80) {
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

export function validateDraft(draft) {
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

export function newDepartureDraft() {
  return {
    id: generateScheduleId(),
    type: 'departure',
    enabled: true,
    recurring: false,
    datetime: new Date().toISOString(),
  };
}

export function newAwayDraft() {
  return {
    id: generateScheduleId(),
    type: 'away',
    enabled: true,
    days: [0, 1, 2, 3, 4],
    away_start: '08:00',
    away_end: '16:00',
  };
}

/** Show or hide the recurring / custom-target field groups inside an open card. */
export function wireScheduleConfigFields(overlay) {
  if (!overlay) return;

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
}
