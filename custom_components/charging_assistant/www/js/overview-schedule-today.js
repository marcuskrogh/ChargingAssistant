/**
 * Overview "Today's Schedule" card — occurrences, skip/resume, and fallbacks.
 */
import { todayDateStr, showToast } from './utils.js';

function isOccurrenceSkipped(scheduleId, dateStr, state) {
  const skips = Array.isArray(state.schedule_skips) ? state.schedule_skips : [];
  return skips.some(s => s.schedule_id === scheduleId && s.date === dateStr);
}

function scheduleLabel(state, scheduleId) {
  const sched = (state.schedules || []).find(
    s => (s.id || s.schedule_id) === scheduleId,
  );
  return sched?.name || '';
}

function todayOccurrences(state) {
  const today = todayDateStr();
  const all = Array.isArray(state.today_schedule_occurrences)
    ? state.today_schedule_occurrences
    : [];
  return all.filter(o => (o.date || today) === today);
}

function formatOccurrenceDetail(occ, defaultTargetSoc = 80) {
  if (occ.type === 'away') {
    const start = occ.away_start || '—';
    const end = occ.away_end || '—';
    return `${start} – ${end}`;
  }
  const time = occ.time || '—';
  const target = Math.round(occ.target_soc ?? defaultTargetSoc);
  return `${time} → ${target}%`;
}

function overviewScheduleSummary(sched) {
  if (sched.type === 'away') {
    const start = sched.away_start || '';
    const end = sched.away_end || '';
    const days = Array.isArray(sched.days) && sched.days.length > 0
      ? `${sched.days.length}d/wk`
      : '';
    const parts = ['Away'];
    if (start && end) parts.push(`${start}–${end}`);
    if (days) parts.push(days);
    return parts.join(' · ');
  }
  const time = sched.time || '';
  const soc = sched.target_soc != null ? `${Math.round(sched.target_soc)}%` : '';
  const parts = ['Departure'];
  if (time) parts.push(time);
  if (soc) parts.push(`→ ${soc}`);
  return parts.join(' · ');
}

export function buildTodayScheduleCard(state, buildCardNameHtml) {
  const today = todayDateStr();
  const occurrences = todayOccurrences(state);

  if (occurrences.length === 0) {
    const allSchedules = Array.isArray(state.schedules) ? state.schedules : [];
    const enabled = allSchedules.filter(s => s.enabled !== false);
    if (enabled.length === 0) {
      return `
        <div class="card card--named ov-today-schedule" style="margin-bottom:16px;">
          ${buildCardNameHtml('Today&rsquo;s Schedule')}
          <div class="card-body">
            <p class="ov-today-empty">No departures or away windows scheduled for today.</p>
          </div>
        </div>`;
    }
    const summaryItems = enabled.map(s => {
      const typeLabel = s.type === 'away' ? 'Away' : 'Departure';
      const name = s.name ? `<span class="ov-today-item__name">${s.name}</span>` : '';
      return `
        <div class="ov-today-item">
          <div class="ov-today-item__main">
            <span class="ov-today-item__type">${typeLabel}</span>
            ${name}
            <span class="ov-today-item__detail">${overviewScheduleSummary(s)}</span>
          </div>
          <div class="ov-today-item__actions">
            <a class="btn-secondary btn-sm" href="#schedule/edit/${s.id || ''}">Edit</a>
          </div>
        </div>`;
    }).join('');
    return `
      <div class="card card--named ov-today-schedule" style="margin-bottom:16px;">
        ${buildCardNameHtml('Schedules')}
        <div class="card-body">
          <div class="ov-today-list">${summaryItems}</div>
        </div>
      </div>`;
  }

  const defaultTargetSoc = state.target_soc_pct ?? 80;
  const items = occurrences.map(occ => {
    const scheduleId = occ.schedule_id || '';
    const skipped = isOccurrenceSkipped(scheduleId, today, state);
    const typeLabel = occ.type === 'away' ? 'Away' : 'Departure';
    const name = scheduleLabel(state, scheduleId);
    const nameHtml = name
      ? `<span class="ov-today-item__name">${name}</span>`
      : '';
    const skippedBadge = skipped
      ? '<span class="ov-today-item__badge">Skipped</span>'
      : '';
    const itemClass = skipped ? ' ov-today-item--skipped' : '';

    return `
      <div class="ov-today-item${itemClass}" data-schedule-id="${scheduleId}">
        <div class="ov-today-item__main">
          <span class="ov-today-item__type">${typeLabel}</span>
          ${nameHtml}
          <span class="ov-today-item__detail">${formatOccurrenceDetail(occ, defaultTargetSoc)}</span>
          ${skippedBadge}
        </div>
        <div class="ov-today-item__actions">
          <button type="button"
                  class="btn-secondary btn-sm ov-today-skip-btn"
                  data-schedule-id="${scheduleId}"
                  data-date="${today}"
                  data-skipped="${skipped ? 'true' : 'false'}">
            ${skipped ? 'Resume today' : 'Skip today'}
          </button>
          <button type="button"
                  class="btn-secondary btn-sm ov-today-edit-btn"
                  data-schedule-id="${scheduleId}"
                  data-date="${today}">Edit</button>
        </div>
      </div>`;
  }).join('');

  return `
    <div class="card card--named ov-today-schedule" style="margin-bottom:16px;">
      ${buildCardNameHtml('Today&rsquo;s Schedule')}
      <div class="card-body">
        <div class="ov-today-list">${items}</div>
      </div>
    </div>`;
}

export function wireTodayScheduleButtons(container, conn, refresh, onEdit) {
  container.querySelectorAll('.ov-today-skip-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const scheduleId = btn.dataset.scheduleId;
      const date = btn.dataset.date || todayDateStr();
      const skipped = btn.dataset.skipped === 'true';
      if (!scheduleId) return;

      const prevLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        if (skipped) {
          const result = await conn.resumeScheduleOccurrence(scheduleId, date);
          if (result == null) throw new Error('resume failed');
          showToast('Schedule resumed for today.');
        } else {
          const result = await conn.skipScheduleOccurrence(scheduleId, date);
          if (result == null) throw new Error('skip failed');
          showToast('Occurrence skipped for today.');
        }
        await refresh();
      } catch {
        showToast('Failed to update schedule.', 'error');
        btn.disabled = false;
        btn.textContent = prevLabel;
      }
    });
  });

  if (typeof onEdit === 'function') {
    container.querySelectorAll('.ov-today-edit-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const scheduleId = btn.dataset.scheduleId;
        const date = btn.dataset.date;
        if (scheduleId && date) onEdit(scheduleId, date);
      });
    });
  }
}
