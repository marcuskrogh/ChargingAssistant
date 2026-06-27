/**
 * schedule.js
 * Weekly Schedule editor page.
 * Loads schedules from the backend, renders an editable list with
 * day-of-week checkboxes, time + SoC inputs, and a plain-text summary.
 */

// ── Constants ──────────────────────────────────────────────────────────────

const DAY_NAMES  = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_FULL   = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// ── Toast ──────────────────────────────────────────────────────────────────

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.style.cssText = `
    position:fixed;bottom:24px;right:24px;z-index:9999;
    padding:12px 20px;border-radius:6px;font-size:13px;font-weight:600;
    background:${ type === 'success' ? '#00d4aa' : '#f44336' };
    color:${ type === 'success' ? '#0d1117' : '#fff' };
    box-shadow:0 4px 16px rgba(0,0,0,0.4);pointer-events:none;
  `;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

// ── Day compression helper ─────────────────────────────────────────────────

/**
 * Converts a sorted array of day indices (0=Mon…6=Sun) into a compact
 * human-readable string.
 *
 * Examples:
 *   [0,1,2,3,4]     → "Mon–Fri"
 *   [5,6]           → "Sat–Sun"
 *   [0,1,2,3,4,5,6] → "Every day"
 *   [0,2,4]         → "Mon, Wed, Fri"
 *   [3]             → "Thu"
 */
function compressDays(days) {
  if (!days || days.length === 0) return '';
  const sorted = [...days].sort((a, b) => a - b);

  if (sorted.length === 7) return 'Every day';

  // Check for a single contiguous run
  if (sorted.length > 1) {
    let contiguous = true;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] !== sorted[i - 1] + 1) { contiguous = false; break; }
    }
    if (contiguous) {
      const first = DAY_NAMES[sorted[0]];
      const last  = DAY_NAMES[sorted[sorted.length - 1]];
      return `${first}–${last}`;
    }
  }

  // Fallback: comma-separated day names
  return sorted.map(d => DAY_NAMES[d]).join(', ');
}

// ── Plain-text schedule summary ────────────────────────────────────────────

function buildScheduleSummary(schedules) {
  const enabled = (schedules || []).filter(s => s.enabled && Array.isArray(s.days) && s.days.length);

  if (!enabled.length) {
    return `
      <div class="card" style="margin-bottom:20px;">
        <div class="card-header"><span class="card-title">Schedule Summary</span></div>
        <div class="card-body">
          <p style="font-size:13px;color:#6b7280;margin:0;">No schedules configured.</p>
        </div>
      </div>
    `;
  }

  // Group by time + soc so identical slots merge their days
  const groups = new Map();
  for (const sch of enabled) {
    const key = `${sch.time || '07:00'}|${sch.target_soc ?? 80}`;
    if (!groups.has(key)) {
      groups.set(key, { time: sch.time || '07:00', soc: sch.target_soc ?? 80, days: [] });
    }
    for (const d of sch.days) {
      if (!groups.get(key).days.includes(d)) groups.get(key).days.push(d);
    }
  }

  const items = [...groups.values()]
    .map(g => {
      const label = compressDays(g.days);
      return `<div style="font-size:13px;color:#e8eaed;">${label} at ${g.time} → ${g.soc}%</div>`;
    })
    .join('');

  return `
    <div class="card" style="margin-bottom:20px;">
      <div class="card-header"><span class="card-title">Schedule Summary</span></div>
      <div class="card-body">
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${items}
        </div>
      </div>
    </div>
  `;
}

// ── Schedule row HTML ──────────────────────────────────────────────────────

function scheduleRowHtml(sch, idx) {
  const days    = Array.isArray(sch.days) ? sch.days : [];
  const dayBoxes = DAY_NAMES.map((name, d) =>
    `<label style="display:flex;flex-direction:column;align-items:center;gap:3px;cursor:pointer;">
       <input type="checkbox" data-day="${d}" class="day-cb"
              ${ days.includes(d) ? 'checked' : '' }
              style="width:18px;height:18px;accent-color:#00d4aa;cursor:pointer;">
       <span style="font-size:11px;color:#9aa0a8;">${name}</span>
     </label>`
  ).join('');

  return `
    <div class="schedule-row card" data-idx="${idx}" style="margin-bottom:12px;">
      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:16px;">
        <!-- Enabled toggle -->
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" class="toggle sch-enabled" ${ sch.enabled ? 'checked' : '' }>
          <span style="font-size:12px;color:#9aa0a8;">ON</span>
        </label>

        <!-- Days -->
        <div style="display:flex;gap:10px;flex-wrap:wrap;background:var(--bg-primary,#1a1d23);padding:10px;border-radius:6px;">
          ${dayBoxes}
        </div>

        <!-- Time -->
        <div class="form-group" style="margin:0;min-width:110px;">
          <label class="form-label" style="font-size:11px;">Departure</label>
          <input type="time" class="form-input sch-time" value="${sch.time || '07:00'}"
                 style="padding:6px 8px;font-size:13px;">
        </div>

        <!-- Target SoC -->
        <div class="form-group" style="margin:0;min-width:90px;">
          <label class="form-label" style="font-size:11px;">Target SoC %</label>
          <input type="number" class="form-input sch-soc" min="0" max="100" step="1"
                 value="${sch.target_soc ?? 80}" style="padding:6px 8px;font-size:13px;">
        </div>

        <!-- Remove -->
        <button class="btn-danger btn-sm btn-remove-schedule" data-idx="${idx}"
                style="margin-left:auto;align-self:flex-end;">Remove</button>
      </div>
    </div>
  `;
}

// ── Collect schedules from DOM ─────────────────────────────────────────────

function collectSchedules(container) {
  const schedules = [];
  container.querySelectorAll('.schedule-row').forEach((row) => {
    const enabled  = row.querySelector('.sch-enabled')?.checked ?? true;
    const time     = row.querySelector('.sch-time')?.value || '07:00';
    const targetSoc = parseFloat(row.querySelector('.sch-soc')?.value ?? 80);
    const days     = [];
    row.querySelectorAll('.day-cb').forEach((cb) => {
      if (cb.checked) days.push(parseInt(cb.dataset.day, 10));
    });
    schedules.push({ enabled, days, time, target_soc: isNaN(targetSoc) ? 80 : targetSoc });
  });
  return schedules;
}

// ── Main render ────────────────────────────────────────────────────────────

export async function renderSchedule(container, state, conn) {
  container.innerHTML = `<div class="loading">Loading schedules...</div>`;

  let schedules = [];
  try {
    schedules = (await conn.getSchedules()) || [];
  } catch (e) {
    console.warn('[schedule] getSchedules failed:', e);
  }

  function redraw() {
    const listHtml = schedules.length
      ? schedules.map((sch, i) => scheduleRowHtml(sch, i)).join('')
      : `<p style="color:#6b7280;font-size:13px;margin:16px 0;">No schedules yet. Add one to let the system plan optimal charging times for your regular departures.</p>`;

    container.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;flex-wrap:wrap;gap:10px;">
        <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0;">Weekly Schedule</h2>
        <div style="display:flex;gap:8px;">
          <button class="btn-secondary" id="btn-add-schedule">+ Add Schedule</button>
          <button class="btn-primary" id="btn-save-schedules">Save All</button>
        </div>
      </div>

      <!-- Summary -->
      ${buildScheduleSummary(schedules)}

      <!-- Schedule list -->
      <div id="schedule-list">${listHtml}</div>
    `;

    // Add schedule
    container.querySelector('#btn-add-schedule')?.addEventListener('click', () => {
      schedules.push({ enabled: true, days: [0,1,2,3,4], time: '07:00', target_soc: 80 });
      redraw();
    });

    // Save
    container.querySelector('#btn-save-schedules')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      schedules = collectSchedules(container);
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        await conn.saveSchedules(schedules);
        showToast('Schedules saved.');
        redraw();
      } catch {
        showToast('Failed to save schedules.', 'error');
      } finally {
        // btn may have been removed by redraw — no-op
      }
    });

    // Remove buttons
    container.querySelectorAll('.btn-remove-schedule').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.idx, 10);
        schedules = collectSchedules(container); // preserve edits before removal
        schedules.splice(idx, 1);
        redraw();
      });
    });
  }

  redraw();
}
