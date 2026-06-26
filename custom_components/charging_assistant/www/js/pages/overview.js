/**
 * overview.js
 * Overview page — EV status, KPIs, SoC gauge, combined forecast chart,
 * departure setter, and force-charge button.
 */

import { formatPrice, formatPower, formatEnergy, formatSoc, formatTime, buildTimeLabels } from '../utils.js';
import { computeKpis } from '../kpi-engine.js';

// ── Toast helper ───────────────────────────────────────────────────────────

function showToast(container, message, type = 'success') {
  const toast = document.createElement('div');
  toast.style.cssText = `
    position: fixed; bottom: 24px; right: 24px; z-index: 9999;
    padding: 12px 20px; border-radius: 6px; font-size: 13px; font-weight: 600;
    background: ${ type === 'success' ? '#00d4aa' : '#f44336' };
    color: ${ type === 'success' ? '#0d1117' : '#fff' };
    box-shadow: 0 4px 16px rgba(0,0,0,0.4); pointer-events: none;
    animation: fadeIn 0.2s ease;
  `;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

// ── SVG SoC gauge ─────────────────────────────────────────────────────────

function buildGaugeSvg(socPct, targetSocPct, minSocPct, isCharging) {
  const R = 80;
  const cx = 110;
  const cy = 110;
  const strokeW = 14;
  // Arc spans 240 degrees (from 150° to 390°/30°)
  const startAngle = 150;  // degrees
  const totalArc  = 240;   // degrees

  function polarToXY(angleDeg, r) {
    const rad = (angleDeg - 90) * (Math.PI / 180);
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad),
    };
  }

  function arcPath(fromDeg, toDeg, r) {
    const s = polarToXY(fromDeg, r);
    const e = polarToXY(toDeg, r);
    const large = (toDeg - fromDeg) > 180 ? 1 : 0;
    return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`;
  }

  const soc    = Math.max(0, Math.min(100, socPct ?? 0));
  const target = Math.max(0, Math.min(100, targetSocPct ?? 80));
  const minS   = Math.max(0, Math.min(100, minSocPct ?? 20));

  const socAngle    = startAngle + (soc    / 100) * totalArc;
  const targetAngle = startAngle + (target / 100) * totalArc;
  const minAngle    = startAngle + (minS   / 100) * totalArc;

  const fillColor = isCharging ? '#00d4aa' : '#546e7a';

  // Tick mark helper
  function tickPath(angleDeg, innerR, outerR) {
    const inner = polarToXY(angleDeg, innerR);
    const outer = polarToXY(angleDeg, outerR);
    return `M ${inner.x} ${inner.y} L ${outer.x} ${outer.y}`;
  }

  return `
    <svg viewBox="0 0 220 160" xmlns="http://www.w3.org/2000/svg"
         style="width:220px;height:160px;display:block;margin:0 auto;">
      <!-- Track -->
      <path d="${arcPath(startAngle, startAngle + totalArc, R)}"
            fill="none" stroke="#363b44" stroke-width="${strokeW}"
            stroke-linecap="round"/>
      <!-- Fill -->
      ${ soc > 0
        ? `<path d="${arcPath(startAngle, socAngle, R)}"
                fill="none" stroke="${fillColor}" stroke-width="${strokeW}"
                stroke-linecap="round"
                style="transition:stroke-dasharray 0.8s ease;"/>`
        : '' }
      <!-- Min SoC tick (red) -->
      <path d="${tickPath(minAngle, R - strokeW - 2, R + 4)}"
            stroke="#f44336" stroke-width="2.5" stroke-linecap="round"/>
      <!-- Target SoC tick (amber) -->
      <path d="${tickPath(targetAngle, R - strokeW - 2, R + 4)}"
            stroke="#ff9800" stroke-width="2.5" stroke-linecap="round"/>
      <!-- Labels -->
      <text x="${polarToXY(startAngle + 2, R + 18).x}" y="${polarToXY(startAngle + 2, R + 18).y}"
            font-size="9" fill="#6b7280" text-anchor="middle" dominant-baseline="middle">0</text>
      <text x="${polarToXY(startAngle + totalArc - 2, R + 18).x}" y="${polarToXY(startAngle + totalArc - 2, R + 18).y}"
            font-size="9" fill="#6b7280" text-anchor="middle" dominant-baseline="middle">100</text>
      <!-- Centre value -->
      <text x="${cx}" y="${cy - 6}"
            font-family="'JetBrains Mono', monospace" font-size="28" font-weight="700"
            fill="${fillColor}" text-anchor="middle" dominant-baseline="middle">${Math.round(soc)}%</text>
      <text x="${cx}" y="${cy + 22}"
            font-size="10" font-weight="600" letter-spacing="0.08em"
            fill="#6b7280" text-anchor="middle">STATE OF CHARGE</text>
      <!-- Legend -->
      <line x1="${cx - 40}" y1="148" x2="${cx - 30}" y2="148" stroke="#f44336" stroke-width="2"/>
      <text x="${cx - 26}" y="148" font-size="9" fill="#9aa0a8" dominant-baseline="middle">MIN</text>
      <line x1="${cx + 8}" y1="148" x2="${cx + 18}" y2="148" stroke="#ff9800" stroke-width="2"/>
      <text x="${cx + 22}" y="148" font-size="9" fill="#9aa0a8" dominant-baseline="middle">TARGET</text>
    </svg>
  `;
}

// ── Combined forecast chart (SoC line + power fill + price bars) ───────────

function buildForecastChart(state) {
  const horizon       = state.horizon || 24;
  const socForecast   = Array.isArray(state.soc_forecast)   ? state.soc_forecast   : [];
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const dtSeconds     = state.update_interval_s || 1800;

  const n = Math.min(horizon, socForecast.length || priceForecast.length || 24);
  if (n === 0) return '<p style="color:#6b7280;font-size:12px;">No forecast data.</p>';

  const W = 580, H = 200;
  const padL = 36, padR = 10, padT = 12, padB = 30;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  // Price axis (right-implied) — scale 0 to maxPrice
  const prices = priceForecast.slice(0, n).map(Number).filter(v => !isNaN(v));
  const maxPrice = prices.length ? Math.max(...prices) * 1.15 : 0.5;

  // SoC axis 0–100
  function socY(pct) { return padT + chartH - (Math.max(0, Math.min(100, pct)) / 100) * chartH; }
  function priceY(p) { return padT + chartH - (Math.max(0, p) / maxPrice) * chartH; }
  function xAt(i)    { return padL + (i / (n - 1 || 1)) * chartW; }

  let priceBars = '';
  for (let i = 0; i < n; i++) {
    const p = parseFloat(priceForecast[i]);
    if (isNaN(p)) continue;
    const barW = chartW / n;
    const bx   = padL + i * barW;
    const by   = priceY(p);
    const bh   = padT + chartH - by;
    priceBars += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${(barW - 1).toFixed(1)}" height="${bh.toFixed(1)}"
                    fill="#81c784" opacity="0.25" rx="1"/>`;
  }

  // Power fill area
  const maxPower = Math.max(...powerForecast.slice(0, n).map(Number).filter(v => !isNaN(v)), 1);
  let powerPoints = '';
  const pwrPts = [];
  for (let i = 0; i < n; i++) {
    const pw = parseFloat(powerForecast[i]);
    if (!isNaN(pw)) {
      const px = xAt(i);
      const py = padT + chartH - (Math.max(0, pw) / maxPower) * chartH;
      pwrPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
    }
  }
  if (pwrPts.length >= 2) {
    const first = `${padL.toFixed(1)},${(padT + chartH).toFixed(1)}`;
    const last  = `${xAt(n - 1).toFixed(1)},${(padT + chartH).toFixed(1)}`;
    powerPoints = `<polygon points="${first} ${pwrPts.join(' ')} ${last}"
                     fill="rgba(0,212,170,0.22)" stroke="#00d4aa" stroke-width="1.5"/>`;
  }

  // SoC polyline
  const socPts = [];
  for (let i = 0; i < n; i++) {
    const s = parseFloat(socForecast[i]);
    if (!isNaN(s)) socPts.push(`${xAt(i).toFixed(1)},${socY(s).toFixed(1)}`);
  }
  const socLine = socPts.length >= 2
    ? `<polyline points="${socPts.join(' ')}" fill="none" stroke="#4fc3f7" stroke-width="2" stroke-linejoin="round"/>`
    : '';

  // X-axis labels (show every ~6 steps)
  const labels = buildTimeLabels(n, dtSeconds);
  let xLabels = '';
  const step = Math.max(1, Math.round(n / 8));
  for (let i = 0; i < n; i += step) {
    const lx = xAt(i);
    const d  = new Date(labels[i]);
    const txt = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    xLabels += `<text x="${lx.toFixed(1)}" y="${H - 6}" font-size="9" fill="#6b7280" text-anchor="middle">${txt}</text>`;
  }

  // Y-axis SoC ticks
  let yLabels = '';
  for (const tick of [0, 25, 50, 75, 100]) {
    const ty = socY(tick);
    yLabels += `<text x="${padL - 4}" y="${ty.toFixed(1)}" font-size="9" fill="#6b7280" text-anchor="end" dominant-baseline="middle">${tick}</text>`;
    yLabels += `<line x1="${padL}" y1="${ty.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${ty.toFixed(1)}"
                       stroke="#363b44" stroke-width="0.5" stroke-dasharray="3,3"/>`;
  }

  // Legend
  const legend = `
    <rect x="${padL}" y="2" width="10" height="6" fill="rgba(0,212,170,0.22)" stroke="#00d4aa" stroke-width="1"/>
    <text x="${padL + 14}" y="8" font-size="9" fill="#9aa0a8">Power</text>
    <line x1="${padL + 55}" y1="5" x2="${padL + 65}" y2="5" stroke="#4fc3f7" stroke-width="2"/>
    <text x="${padL + 69}" y="8" font-size="9" fill="#9aa0a8">SoC %</text>
    <rect x="${padL + 110}" y="2" width="10" height="6" fill="#81c784" opacity="0.5"/>
    <text x="${padL + 124}" y="8" font-size="9" fill="#9aa0a8">Price</text>
  `;

  return `
    <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"
         style="width:100%;height:${H}px;display:block;">
      ${legend}
      ${yLabels}
      ${priceBars}
      ${powerPoints}
      ${socLine}
      ${xLabels}
    </svg>
  `;
}

// ── Departure form ─────────────────────────────────────────────────────────

function buildDepartureCard(state, conn, container) {
  const depTime = state.departure_time || null;
  const targetSoc = state.target_soc_pct ?? 80;

  // Format for datetime-local input (strip seconds + tz offset to 'YYYY-MM-DDTHH:MM')
  function toLocalInputValue(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (isNaN(d)) return '';
      const pad = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch { return ''; }
  }

  function timeRemaining(isoStr) {
    if (!isoStr) return null;
    const ms = new Date(isoStr).getTime() - Date.now();
    if (ms <= 0) return 'Departure passed';
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    return h > 0 ? `${h}h ${m}m remaining` : `${m}m remaining`;
  }

  const remaining = timeRemaining(depTime);

  return `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <span class="card-title">Next Departure</span>
        <button class="btn-secondary btn-sm" id="btn-show-departure-form">Set Departure</button>
      </div>
      <div class="card-body">
        ${ depTime
          ? `<div style="font-size:14px;color:#e8eaed;margin-bottom:6px;">🕐 ${formatTime(depTime)}</div>
             <div style="font-size:12px;color:#9aa0a8;">Target: ${Math.round(targetSoc)}% SoC</div>
             ${ remaining ? `<div style="font-size:11px;color:#6b7280;margin-top:4px;">${remaining}</div>` : '' }`
          : `<div style="font-size:12px;color:#6b7280;">No departure set.</div>` }
        <div id="departure-form" style="display:none;margin-top:16px;padding-top:16px;border-top:1px solid #363b44;">
          <div class="form-group">
            <label class="form-label">Departure time</label>
            <input type="datetime-local" class="form-input" id="dep-time-input"
                   value="${toLocalInputValue(depTime)}">
          </div>
          <div class="form-group">
            <label class="form-label">Target SoC (%)</label>
            <input type="number" class="form-input" id="dep-soc-input"
                   min="0" max="100" step="1" value="${Math.round(targetSoc)}">
          </div>
          <div style="display:flex;gap:8px;margin-top:8px;">
            <button class="btn-primary btn-sm" id="btn-save-departure">Save</button>
            <button class="btn-secondary btn-sm" id="btn-cancel-departure">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ── Main render ────────────────────────────────────────────────────────────

export function renderOverview(container, state, conn) {
  const kpis = computeKpis(state);

  const connectionBadge = kpis.carConnected
    ? `<span class="badge-connected">&#9679; CONNECTED</span>`
    : `<span class="badge-disconnected">&#9679; DISCONNECTED</span>`;

  const chargingBadge = kpis.isCharging
    ? `<span class="badge-charging">&#9889; CHARGING</span>`
    : kpis.systemEnabled
      ? `<span class="badge-idle">&#9711; SMART IDLE</span>`
      : `<span class="badge-idle">&#9711; MANUAL</span>`;

  const forceBtn = state.force_charging
    ? `<button class="btn-danger" id="btn-force-charge" title="Force charging active">&#9889; FORCE CHARGE ACTIVE</button>`
    : `<button class="btn-secondary" id="btn-force-charge">&#9889; Force Charge 1h</button>`;

  container.innerHTML = `
    <!-- Header row -->
    <div style="display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:20px;">
      <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0;">${kpis.evName}</h2>
      ${connectionBadge}
      ${chargingBadge}
      <span style="margin-left:auto">${forceBtn}</span>
    </div>

    <!-- KPI row -->
    <div class="kpi-grid" style="margin-bottom:24px;">
      <div class="kpi-card">
        <div class="kpi-value" style="color:${ kpis.isCharging ? '#00d4aa' : '#e8eaed' }">
          ${kpis.socPct != null ? Math.round(kpis.socPct) : '—'}
        </div>
        <div class="kpi-label">State of Charge</div>
        <div class="kpi-unit">%</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${kpis.chargingPower != null ? kpis.chargingPower.toFixed(1) : '0.0'}</div>
        <div class="kpi-label">Charging Power</div>
        <div class="kpi-unit">kW</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${kpis.sessionEnergy != null ? kpis.sessionEnergy.toFixed(1) : '0.0'}</div>
        <div class="kpi-label">Session Energy</div>
        <div class="kpi-unit">kWh</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${kpis.sessionCost != null ? kpis.sessionCost.toFixed(2) : '0.00'}</div>
        <div class="kpi-label">Session Cost</div>
        <div class="kpi-unit">€</div>
      </div>
    </div>

    <!-- Gauge + forecast layout -->
    <div class="grid-2" style="margin-bottom:24px;align-items:start;">
      <!-- SoC gauge -->
      <div class="card">
        <div class="card-header"><span class="card-title">Battery Status</span></div>
        <div class="card-body" style="padding-top:8px;">
          ${buildGaugeSvg(kpis.socPct, kpis.targetSocPct, kpis.minSocPct, kpis.isCharging)}
          <div style="display:flex;justify-content:space-around;margin-top:12px;">
            <div style="text-align:center;">
              <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;">MIN</div>
              <div style="font-family:monospace;color:#f44336;font-size:14px;">${Math.round(kpis.minSocPct ?? 20)}%</div>
            </div>
            <div style="text-align:center;">
              <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;">CURRENT</div>
              <div style="font-family:monospace;color:${ kpis.isCharging ? '#00d4aa' : '#e8eaed' };font-size:14px;">${Math.round(kpis.socPct ?? 0)}%</div>
            </div>
            <div style="text-align:center;">
              <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;">TARGET</div>
              <div style="font-family:monospace;color:#ff9800;font-size:14px;">${Math.round(kpis.targetSocPct ?? 80)}%</div>
            </div>
          </div>
          ${ kpis.estimatedFullTime
            ? `<div style="margin-top:12px;text-align:center;font-size:11px;color:#9aa0a8;">Est. full: <strong style="color:#00d4aa;">${formatTime(kpis.estimatedFullTime)}</strong></div>`
            : '' }
        </div>
      </div>

      <!-- Forecast chart -->
      <div class="card">
        <div class="card-header"><span class="card-title">48h Forecast</span>
          <span style="font-size:11px;color:#6b7280;">SoC · Power · Price</span>
        </div>
        <div class="card-body">
          ${buildForecastChart(state)}
        </div>
      </div>
    </div>

    <!-- Departure card -->
    ${buildDepartureCard(state, conn, container)}

    <!-- Solver status -->
    <div class="card">
      <div class="card-header"><span class="card-title">Solver Status</span></div>
      <div class="card-body" style="display:flex;gap:24px;flex-wrap:wrap;">
        <div>
          <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">OCP STATUS</div>
          <div style="font-family:monospace;font-size:14px;color:${
            kpis.ocpStatus === 'optimal' ? '#00d4aa'
            : kpis.ocpStatus === 'idle'   ? '#9aa0a8'
            : '#f44336'
          };">${(kpis.ocpStatus || '—').toUpperCase()}</div>
        </div>
        <div>
          <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">SOLVE TIME</div>
          <div style="font-family:monospace;font-size:14px;color:#e8eaed;">${kpis.solveMs != null ? kpis.solveMs.toFixed(1) + ' ms' : '—'}</div>
        </div>
        <div>
          <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">CURRENT PRICE</div>
          <div style="font-family:monospace;font-size:14px;color:#81c784;">${kpis.priceNow != null ? formatPrice(kpis.priceNow) : '—'}</div>
        </div>
        <div>
          <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">AVG PRICE</div>
          <div style="font-family:monospace;font-size:14px;color:#9aa0a8;">${kpis.avgForecastPrice != null ? formatPrice(kpis.avgForecastPrice) : '—'}</div>
        </div>
      </div>
    </div>
  `;

  // ── Wire events ──────────────────────────────────────────────────────────

  // Force charge button
  const forceChargeBtn = container.querySelector('#btn-force-charge');
  if (forceChargeBtn) {
    forceChargeBtn.addEventListener('click', async () => {
      forceChargeBtn.disabled = true;
      forceChargeBtn.textContent = '...';
      try {
        await conn.forceCharge(60);
        showToast(container, 'Force charge activated for 1 hour.');
        const newState = await conn.getState();
        renderOverview(container, newState, conn);
      } catch (e) {
        showToast(container, 'Failed to activate force charge.', 'error');
        forceChargeBtn.disabled = false;
      }
    });
  }

  // Departure form toggle
  const showFormBtn = container.querySelector('#btn-show-departure-form');
  const depForm     = container.querySelector('#departure-form');
  if (showFormBtn && depForm) {
    showFormBtn.addEventListener('click', () => {
      depForm.style.display = depForm.style.display === 'none' ? 'block' : 'none';
    });
  }

  const cancelBtn = container.querySelector('#btn-cancel-departure');
  if (cancelBtn && depForm) {
    cancelBtn.addEventListener('click', () => { depForm.style.display = 'none'; });
  }

  const saveDepBtn = container.querySelector('#btn-save-departure');
  if (saveDepBtn) {
    saveDepBtn.addEventListener('click', async () => {
      const timeInput = container.querySelector('#dep-time-input');
      const socInput  = container.querySelector('#dep-soc-input');
      const isoTime   = timeInput ? new Date(timeInput.value).toISOString() : null;
      const targetSoc = socInput  ? parseFloat(socInput.value) : 80;
      if (!isoTime || isNaN(new Date(isoTime))) {
        showToast(container, 'Invalid departure time.', 'error');
        return;
      }
      saveDepBtn.disabled = true;
      saveDepBtn.textContent = 'Saving...';
      try {
        await conn.setDeparture(isoTime, targetSoc);
        showToast(container, 'Departure time saved.');
        const newState = await conn.getState();
        renderOverview(container, newState, conn);
      } catch (e) {
        showToast(container, 'Failed to save departure.', 'error');
        saveDepBtn.disabled = false;
        saveDepBtn.textContent = 'Save';
      }
    });
  }
}
