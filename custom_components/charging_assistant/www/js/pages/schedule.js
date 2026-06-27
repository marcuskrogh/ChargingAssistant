/**
 * schedule.js
 * Recurring Departure Schedule editor page.
 * Loads schedules from the backend, renders an editable list with
 * day-of-week checkboxes, time + SoC inputs, and a SVG weekly timeline.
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

// ── SVG weekly timeline ────────────────────────────────────────────────────

function buildTimeline(schedules) {
  const W = 580, H = 110;
  const padL = 36, padR = 10, padT = 10, padB = 18;
  const chartW = W - padL - padR;
  const rowH   = (H - padT - padB) / 7;

  // Time to x position (0–24h)
  function timeX(timeStr) {
    if (!timeStr) return padL;
    const [h, m] = timeStr.split(':').map(Number);
    return padL + ((h + m / 60) / 24) * chartW;
  }

  // Hour grid lines
  let grid = '';
  for (let h = 0; h <= 24; h += 6) {
    const x = padL + (h / 24) * chartW;
    grid += `<line x1="${x}" y1="${padT}" x2="${x}" y2="${H - padB}"
              stroke="#363b44" stroke-width="0.5" stroke-dasharray="2,2"/>`;
    grid += `<text x="${x}" y="${H - 4}" font-size="8" fill="#6b7280" text-anchor="middle">${String(h).padStart(2,'0')}:00</text>`;
  }

  // Day labels + rows
  let rows = '';
  for (let d = 0; d < 7; d++) {
    const y = padT + d * rowH;
    rows += `<text x="${padL - 4}" y="${y + rowH/2}" font-size="9" fill="#6b7280"
              text-anchor="end" dominant-baseline="middle">${DAY_NAMES[d]}</text>`;
    rows += `<rect x="${padL}" y="${y + 2}" width="${chartW}" height="${rowH - 4}"
              fill="#22262e" rx="2"/>`;
  }

  // Schedule blocks
  let blocks = '';
  for (const sch of schedules) {
    if (!sch.enabled) continue;
    const days = Array.isArray(sch.days) ? sch.days : [];
    const x = timeX(sch.time);
    for (const d of days) {
      if (d < 0 || d > 6) continue;
      const y = padT + d * rowH;
      // Draw a vertical marker at departure time
      blocks += `
        <rect x="${(x - 3).toFixed(1)}" y="${(y + 2).toFixed(1)}"
              width="6" height="${(rowH - 4).toFixed(1)}"
              fill="#00d4aa" rx="2" opacity="0.85"/>
        <title>Day ${DAY_FULL[d]}: ${sch.time} → ${sch.target_soc ?? 80}% SoC</title>
      `;
      // Implied charging window: 6h before departure in teal
      const chargingX = timeX(sch.time) - (6 / 24) * chartW;
      if (chargingX >= padL) {
        blocks += `<rect x="${chargingX.toFixed(1)}" y="${(y + 4).toFixed(1)}"
                        width="${(x - chargingX).toFixed(1)}" height="${(rowH - 8).toFixed(1)}"
                        fill="#00d4aa" rx="2" opacity="0.15"/>`;
      }
    }
  }

  return `
    <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"
         style="width:100%;height:${H}px;display:block;">
      ${grid}
      ${rows}
      ${blocks}
    </svg>
  `;
}

// ── Schedule row HTML ──────────────────────────────────────────────────────

function scheduleRowHtml(sch, idx) {
  const days    = Array.isArray(sch.days) ? sch.days : [];
  const dayBoxes = DAY_NAMES.map((name, d) =>
    `<label style="display:flex;flex-direction:column;align-items:center;gap:3px;cursor:pointer;">
       <input type="checkbox" data-day="${d}" class="day-cb"
              ${ days.includes(d) ? 'checked' : '' }
              style="width:16px;height:16px;accent-color:#00d4aa;cursor:pointer;">
       <span style="font-size:9px;color:#9aa0a8;">${name}</span>
     </label>`
  ).join('');

  return `
    <div class="schedule-row card" data-idx="${idx}" style="margin-bottom:12px;">
      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:16px;">
        <!-- Enabled toggle -->
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;" title="Enable/disable this schedule">
          <input type="checkbox" class="toggle sch-enabled" ${ sch.enabled ? 'checked' : '' }>
          <span style="font-size:12px;color:#9aa0a8;">ON</span>
        </label>

        <!-- Days -->
        <div style="display:flex;gap:8px;align-items:center;">
          ${dayBoxes}
        </div>

        <!-- Time -->
        <div class="form-group" style="margin:0;min-width:110px;">
          <label class="form-label" style="font-size:9px;">Departure</label>
          <input type="time" class="form-input sch-time" value="${sch.time || '07:00'}"
                 style="padding:6px 8px;font-size:13px;">
        </div>

        <!-- Target SoC -->
        <div class="form-group" style="margin:0;min-width:90px;">
          <label class="form-label" style="font-size:9px;">Target SoC %</label>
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
      : `<p style="color:#6b7280;font-size:13px;margin:16px 0;">No schedules. Click "Add Schedule" to create one.</p>`;

    container.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;flex-wrap:wrap;gap:10px;">
        <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0;">Recurring Departure Schedule</h2>
        <div style="display:flex;gap:8px;">
          <button class="btn-secondary" id="btn-add-schedule">+ Add Schedule</button>
          <button class="btn-primary" id="btn-save-schedules">Save All</button>
        </div>
      </div>

      <!-- Timeline -->
      <div class="card" style="margin-bottom:20px;">
        <div class="card-header"><span class="card-title">Weekly Timeline</span>
          <span style="font-size:11px;color:#6b7280;">Departure markers &amp; charge windows</span>
        </div>
        <div class="card-body">${buildTimeline(schedules)}</div>
      </div>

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
