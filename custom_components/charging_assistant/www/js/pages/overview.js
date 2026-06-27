/**
 * overview.js — EV status, KPIs, SoC gauge, forecast chart,
 * charging schedule table, departure setter, force-charge.
 */

import { formatPrice, formatPower, formatEnergy, formatSoc, formatTime, buildTimeLabels } from '../utils.js';
import { computeKpis } from '../kpi-engine.js';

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

// ── Advisory mode banner ────────────────────────────────────────────────────

function buildAdvisoryBanner(state) {
  if (!state.advisory_mode) return '';
  const missingItems = [];
  if (!state.has_charger_entity)     missingItems.push('charger entity');
  if (!state.has_soc_sensor)         missingItems.push('SoC sensor');
  if (!state.has_car_connected_sensor) missingItems.push('car connected sensor');
  return `
    <div style="background:rgba(255,152,0,0.1);border:1px solid rgba(255,152,0,0.4);
                border-radius:8px;padding:14px 18px;margin-bottom:20px;
                display:flex;align-items:flex-start;gap:12px;">
      <span style="font-size:20px;line-height:1.2;">&#9889;</span>
      <div>
        <div style="font-weight:700;font-size:12px;color:#ff9800;letter-spacing:0.08em;margin-bottom:5px;">
          ADVISORY MODE
        </div>
        <div style="font-size:12px;color:#9aa0a8;line-height:1.7;">
          Charging Assistant is computing the optimal schedule but is not controlling any hardware
          ${ missingItems.length ? '(missing: ' + missingItems.join(', ') + ')' : '' }.
          Follow the <strong style="color:#e8eaed;">Charging Schedule</strong> below to plug in and out at the optimal times.
          ${ !state.has_soc_sensor ? '<br>Set your current battery level below to get an accurate schedule.' : '' }
        </div>
      </div>
    </div>
  `;
}

// ── Manual SoC input (shown when no SoC sensor configured) ─────────────────

function buildManualSocCard(state) {
  if (state.has_soc_sensor) return '';
  const currentSoc = Math.round(state.soc ?? 50);
  return `
    <div class="card" style="margin-bottom:16px;border-color:rgba(255,152,0,0.3);">
      <div class="card-header">
        <span class="card-title">Battery Level</span>
        <span style="font-size:10px;color:#ff9800;letter-spacing:0.06em;font-weight:600;">MANUAL INPUT</span>
      </div>
      <div class="card-body">
        <p style="font-size:12px;color:#9aa0a8;margin-bottom:14px;">
          No SoC sensor is configured. Enter your car's current battery level so the
          schedule is computed from the right starting point.
        </p>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <input type="range" id="soc-slider" min="0" max="100" step="1"
                 value="${currentSoc}"
                 style="width:160px;accent-color:#00d4aa;cursor:pointer;">
          <input type="number" id="soc-number-input" class="form-input"
                 min="0" max="100" step="1" value="${currentSoc}"
                 style="width:70px;">
          <span style="color:#9aa0a8;font-size:13px;">%</span>
          <button class="btn-primary btn-sm" id="btn-set-soc">Update Schedule</button>
        </div>
        <p style="font-size:11px;color:#6b7280;margin-top:10px;">
          Using: <strong style="color:#e8eaed;">${currentSoc}%</strong>
          &nbsp;&middot;&nbsp;
          ${ state.manual_soc_set ? 'Manually set' : 'Default value' }
        </p>
      </div>
    </div>
  `;
}

// ── SoC gauge SVG ─────────────────────────────────────────────────────────

function buildGaugeSvg(socPct, targetSocPct, minSocPct, isCharging) {
  const R = 80, cx = 110, cy = 110, strokeW = 14;
  const startAngle = 150, totalArc = 240;

  function polarToXY(angleDeg, r) {
    const rad = (angleDeg - 90) * (Math.PI / 180);
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  function arcPath(fromDeg, toDeg, r) {
    const s = polarToXY(fromDeg, r), e = polarToXY(toDeg, r);
    const large = (toDeg - fromDeg) > 180 ? 1 : 0;
    return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`;
  }

  function tickPath(angleDeg, innerR, outerR) {
    const inner = polarToXY(angleDeg, innerR), outer = polarToXY(angleDeg, outerR);
    return `M ${inner.x} ${inner.y} L ${outer.x} ${outer.y}`;
  }

  const soc    = Math.max(0, Math.min(100, socPct ?? 0));
  const target = Math.max(0, Math.min(100, targetSocPct ?? 80));
  const minS   = Math.max(0, Math.min(100, minSocPct ?? 20));
  const socAngle    = startAngle + (soc    / 100) * totalArc;
  const targetAngle = startAngle + (target / 100) * totalArc;
  const minAngle    = startAngle + (minS   / 100) * totalArc;
  const fillColor   = isCharging ? '#00d4aa' : '#546e7a';

  return `
    <svg viewBox="0 0 220 160" xmlns="http://www.w3.org/2000/svg"
         style="width:220px;height:160px;display:block;margin:0 auto;">
      <path d="${arcPath(startAngle, startAngle + totalArc, R)}"
            fill="none" stroke="#363b44" stroke-width="${strokeW}" stroke-linecap="round"/>
      ${ soc > 0 ? `<path d="${arcPath(startAngle, socAngle, R)}"
            fill="none" stroke="${fillColor}" stroke-width="${strokeW}" stroke-linecap="round"/>` : '' }
      <path d="${tickPath(minAngle, R - strokeW - 2, R + 4)}" stroke="#f44336" stroke-width="2.5" stroke-linecap="round"/>
      <path d="${tickPath(targetAngle, R - strokeW - 2, R + 4)}" stroke="#ff9800" stroke-width="2.5" stroke-linecap="round"/>
      <text x="${polarToXY(startAngle + 2, R + 18).x.toFixed(1)}" y="${polarToXY(startAngle + 2, R + 18).y.toFixed(1)}"
            font-size="9" fill="#6b7280" text-anchor="middle" dominant-baseline="middle">0</text>
      <text x="${polarToXY(startAngle + totalArc - 2, R + 18).x.toFixed(1)}" y="${polarToXY(startAngle + totalArc - 2, R + 18).y.toFixed(1)}"
            font-size="9" fill="#6b7280" text-anchor="middle" dominant-baseline="middle">100</text>
      <text x="${cx}" y="${cy - 6}"
            font-family="'JetBrains Mono',monospace" font-size="28" font-weight="700"
            fill="${fillColor}" text-anchor="middle" dominant-baseline="middle">${Math.round(soc)}%</text>
      <text x="${cx}" y="${cy + 22}"
            font-size="10" font-weight="600" letter-spacing="0.08em"
            fill="#6b7280" text-anchor="middle">STATE OF CHARGE</text>
      <line x1="${cx - 40}" y1="148" x2="${cx - 30}" y2="148" stroke="#f44336" stroke-width="2"/>
      <text x="${cx - 26}" y="148" font-size="9" fill="#9aa0a8" dominant-baseline="middle">MIN</text>
      <line x1="${cx + 8}" y1="148" x2="${cx + 18}" y2="148" stroke="#ff9800" stroke-width="2"/>
      <text x="${cx + 22}" y="148" font-size="9" fill="#9aa0a8" dominant-baseline="middle">TARGET</text>
    </svg>
  `;
}

// ── Forecast chart ─────────────────────────────────────────────────────────

function buildForecastChart(state) {
  const horizon       = state.horizon || 24;
  const socForecast   = Array.isArray(state.soc_forecast)   ? state.soc_forecast   : [];
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const dtSeconds     = state.update_interval_s || 1800;

  const n = Math.min(horizon, Math.max(socForecast.length, priceForecast.length, 1));
  if (n === 0) return '<p style="color:#6b7280;font-size:12px;">No forecast data.</p>';

  const W = 580, H = 200, padL = 36, padR = 10, padT = 12, padB = 30;
  const chartW = W - padL - padR, chartH = H - padT - padB;

  const prices = priceForecast.slice(0, n).map(Number).filter(v => !isNaN(v));
  const maxPrice = prices.length ? Math.max(...prices) * 1.15 : 0.5;

  function socY(pct)  { return padT + chartH - (Math.max(0, Math.min(100, pct)) / 100) * chartH; }
  function priceY(p)  { return padT + chartH - (Math.max(0, p) / maxPrice) * chartH; }
  function xAt(i)     { return padL + (i / (n - 1 || 1)) * chartW; }

  let priceBars = '';
  for (let i = 0; i < n; i++) {
    const p = parseFloat(priceForecast[i]);
    if (isNaN(p)) continue;
    const barW = chartW / n;
    const bx = padL + i * barW, by = priceY(p), bh = padT + chartH - by;
    priceBars += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${(barW - 1).toFixed(1)}" height="${bh.toFixed(1)}" fill="#81c784" opacity="0.25" rx="1"/>`;
  }

  // Power fill — highlight charging windows
  const maxPower = Math.max(...powerForecast.slice(0, n).map(Number).filter(v => !isNaN(v) && v > 0), 0.01);
  const pwrPts = [];
  for (let i = 0; i < n; i++) {
    const pw = parseFloat(powerForecast[i]);
    if (!isNaN(pw)) pwrPts.push(`${xAt(i).toFixed(1)},${(padT + chartH - (Math.max(0, pw) / maxPower) * chartH).toFixed(1)}`);
  }
  const powerFill = pwrPts.length >= 2
    ? `<polygon points="${padL.toFixed(1)},${(padT + chartH).toFixed(1)} ${pwrPts.join(' ')} ${xAt(n-1).toFixed(1)},${(padT + chartH).toFixed(1)}"
         fill="rgba(0,212,170,0.22)" stroke="#00d4aa" stroke-width="1.5"/>` : '';

  // SoC polyline
  const socPts = [];
  for (let i = 0; i < n; i++) {
    const s = parseFloat(socForecast[i]);
    if (!isNaN(s)) socPts.push(`${xAt(i).toFixed(1)},${socY(s).toFixed(1)}`);
  }
  const socLine = socPts.length >= 2
    ? `<polyline points="${socPts.join(' ')}" fill="none" stroke="#4fc3f7" stroke-width="2" stroke-linejoin="round"/>` : '';

  // X-axis time labels
  const labels = buildTimeLabels(n, dtSeconds);
  let xLabels = '', yLabels = '';
  const step = Math.max(1, Math.round(n / 8));
  for (let i = 0; i < n; i += step) {
    const d = new Date(labels[i]);
    const txt = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    xLabels += `<text x="${xAt(i).toFixed(1)}" y="${H - 6}" font-size="9" fill="#6b7280" text-anchor="middle">${txt}</text>`;
  }
  for (const tick of [0, 25, 50, 75, 100]) {
    const ty = socY(tick);
    yLabels += `<text x="${padL - 4}" y="${ty.toFixed(1)}" font-size="9" fill="#6b7280" text-anchor="end" dominant-baseline="middle">${tick}</text>`;
    yLabels += `<line x1="${padL}" y1="${ty.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#363b44" stroke-width="0.5" stroke-dasharray="3,3"/>`;
  }

  return `
    <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:${H}px;display:block;">
      <rect x="${padL}" y="2" width="10" height="6" fill="rgba(0,212,170,0.22)" stroke="#00d4aa" stroke-width="1"/>
      <text x="${padL + 14}" y="8" font-size="9" fill="#9aa0a8">Power</text>
      <line x1="${padL + 55}" y1="5" x2="${padL + 65}" y2="5" stroke="#4fc3f7" stroke-width="2"/>
      <text x="${padL + 69}" y="8" font-size="9" fill="#9aa0a8">SoC %</text>
      <rect x="${padL + 110}" y="2" width="10" height="6" fill="#81c784" opacity="0.5"/>
      <text x="${padL + 124}" y="8" font-size="9" fill="#9aa0a8">Price</text>
      ${yLabels}${priceBars}${powerFill}${socLine}${xLabels}
    </svg>
  `;
}

// ── Charging schedule table (derived from power_forecast) ──────────────────

function buildChargingScheduleCard(state) {
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const dtSeconds = state.update_interval_s || 1800;
  const now = new Date();

  // Find contiguous charging blocks
  const blocks = [];
  let inBlock = false, blockStart = 0;
  for (let i = 0; i <= powerForecast.length; i++) {
    const charging = i < powerForecast.length && powerForecast[i] > 0.01;
    if (charging && !inBlock) { inBlock = true; blockStart = i; }
    else if (!charging && inBlock) {
      inBlock = false;
      const startTime = new Date(now.getTime() + blockStart * dtSeconds * 1000);
      const endTime   = new Date(now.getTime() + i * dtSeconds * 1000);
      const bPrices   = priceForecast.slice(blockStart, i).map(Number).filter(v => !isNaN(v));
      const bPowers   = powerForecast.slice(blockStart, i).map(Number).filter(v => !isNaN(v));
      const avgPrice  = bPrices.length ? bPrices.reduce((a,b)=>a+b,0)/bPrices.length : null;
      const energyKwh = bPowers.reduce((a,p) => a + p * dtSeconds / 3600, 0);
      const durationMin = (i - blockStart) * dtSeconds / 60;
      blocks.push({ startTime, endTime, avgPrice, energyKwh, durationMin });
    }
  }

  const isToday = d => d.toDateString() === now.toDateString();
  const isTomorrow = d => {
    const t = new Date(now); t.setDate(t.getDate() + 1);
    return d.toDateString() === t.toDateString();
  };
  const fmtTime = d => d.toLocaleTimeString(undefined, { hour:'2-digit', minute:'2-digit', hour12:false });
  const fmtDay  = d => isToday(d) ? 'Today' : isTomorrow(d) ? 'Tomorrow'
    : d.toLocaleDateString(undefined, { weekday:'short', month:'short', day:'numeric' });
  const fmtDur  = m => m >= 60 ? `${Math.floor(m/60)}h ${Math.round(m%60)}m` : `${Math.round(m)}m`;

  if (powerForecast.length === 0) {
    return `<div class="card" style="margin-bottom:16px;">
      <div class="card-header"><span class="card-title">Charging Schedule</span></div>
      <div class="card-body"><p style="font-size:12px;color:#6b7280;">No forecast data yet. Waiting for next update cycle...</p></div>
    </div>`;
  }

  if (blocks.length === 0) {
    return `<div class="card" style="margin-bottom:16px;">
      <div class="card-header"><span class="card-title">Charging Schedule</span></div>
      <div class="card-body"><p style="font-size:12px;color:#6b7280;">No charging recommended in the forecast window. Battery may already be at target, or prices are uniformly high.</p></div>
    </div>`;
  }

  const rows = blocks.map(b => `
    <tr style="border-bottom:1px solid #2a2f38;">
      <td style="padding:10px 12px;">
        <div style="font-size:11px;color:#6b7280;">${fmtDay(b.startTime)}</div>
        <div style="font-family:monospace;font-size:13px;color:#e8eaed;">
          ${fmtTime(b.startTime)} &ndash; ${fmtTime(b.endTime)}
        </div>
      </td>
      <td style="padding:10px 12px;text-align:center;">
        <span style="background:#00d4aa;color:#0d1117;font-size:10px;font-weight:700;
                     padding:3px 9px;border-radius:4px;letter-spacing:0.05em;">PLUG IN</span>
      </td>
      <td style="padding:10px 12px;font-family:monospace;font-size:12px;color:#81c784;text-align:right;">
        ${ b.avgPrice != null ? (b.avgPrice * 100).toFixed(1) + '&#162;/kWh' : '&mdash;' }
      </td>
      <td style="padding:10px 12px;font-family:monospace;font-size:12px;color:#4fc3f7;text-align:right;">
        ~${b.energyKwh.toFixed(1)} kWh
      </td>
      <td style="padding:10px 12px;font-size:11px;color:#9aa0a8;text-align:right;">
        ${fmtDur(b.durationMin)}
      </td>
    </tr>`).join('');

  return `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <span class="card-title">Charging Schedule</span>
        <span style="font-size:11px;color:#9aa0a8;">${blocks.length} window${ blocks.length !== 1 ? 's' : '' }</span>
      </div>
      <div class="card-body" style="padding:0;">
        <table style="width:100%;border-collapse:collapse;">
          <thead>
            <tr style="border-bottom:1px solid #363b44;">
              <th style="padding:8px 12px;text-align:left;font-size:10px;color:#6b7280;letter-spacing:0.06em;">TIME WINDOW</th>
              <th style="padding:8px 12px;font-size:10px;color:#6b7280;letter-spacing:0.06em;">ACTION</th>
              <th style="padding:8px 12px;text-align:right;font-size:10px;color:#6b7280;letter-spacing:0.06em;">AVG PRICE</th>
              <th style="padding:8px 12px;text-align:right;font-size:10px;color:#6b7280;letter-spacing:0.06em;">ENERGY</th>
              <th style="padding:8px 12px;text-align:right;font-size:10px;color:#6b7280;letter-spacing:0.06em;">DURATION</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

// ── Departure card ─────────────────────────────────────────────────────────

function buildDepartureCard(state) {
  const depTime  = state.departure_time || null;
  const targetSoc = state.target_soc_pct ?? 80;

  function toLocalInput(isoStr) {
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
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
    return h > 0 ? `${h}h ${m}m remaining` : `${m}m remaining`;
  }

  return `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <span class="card-title">Next Departure</span>
        <button class="btn-secondary btn-sm" id="btn-show-departure-form">Set Departure</button>
      </div>
      <div class="card-body">
        ${ depTime
          ? `<div style="font-size:14px;color:#e8eaed;margin-bottom:6px;">&#128336; ${formatTime(depTime)}</div>
             <div style="font-size:12px;color:#9aa0a8;">Target: ${Math.round(targetSoc)}% SoC</div>
             ${ timeRemaining(depTime) ? `<div style="font-size:11px;color:#6b7280;margin-top:4px;">${timeRemaining(depTime)}</div>` : '' }`
          : '<div style="font-size:12px;color:#6b7280;">No departure set.</div>' }
        <div id="departure-form" style="display:none;margin-top:16px;padding-top:16px;border-top:1px solid #363b44;">
          <div class="form-group">
            <label class="form-label">Departure time</label>
            <input type="datetime-local" class="form-input" id="dep-time-input" value="${toLocalInput(depTime)}">
          </div>
          <div class="form-group">
            <label class="form-label">Target SoC (%)</label>
            <input type="number" class="form-input" id="dep-soc-input" min="0" max="100" step="1" value="${Math.round(targetSoc)}">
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

  const connBadge = kpis.carConnected
    ? `<span class="badge-connected">&#9679; CONNECTED</span>`
    : `<span class="badge-disconnected">&#9679; DISCONNECTED</span>`;

  const chargeBadge = kpis.isCharging
    ? `<span class="badge-charging">&#9889; CHARGING</span>`
    : kpis.systemEnabled
      ? `<span class="badge-idle">&#9711; SMART IDLE</span>`
      : `<span class="badge-idle">&#9711; MANUAL</span>`;

  const advisoryBadge = state.advisory_mode
    ? `<span style="font-size:10px;font-weight:700;color:#ff9800;letter-spacing:0.06em;padding:3px 8px;background:rgba(255,152,0,0.12);border-radius:4px;">ADVISORY</span>`
    : '';

  const forceBtn = state.force_charging
    ? `<button class="btn-danger" id="btn-force-charge">&#9889; FORCE ${ state.advisory_mode ? 'ADVISORY' : 'CHARGE' } ACTIVE</button>`
    : `<button class="btn-secondary" id="btn-force-charge">&#9889; ${ state.advisory_mode ? 'Force Advisory 1h' : 'Force Charge 1h' }</button>`;

  container.innerHTML = `
    ${buildAdvisoryBanner(state)}

    <div style="display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:20px;">
      <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0;">${kpis.evName}</h2>
      ${connBadge} ${chargeBadge} ${advisoryBadge}
      <span style="margin-left:auto;">${forceBtn}</span>
    </div>

    <div class="kpi-grid" style="margin-bottom:24px;">
      <div class="kpi-card">
        <div class="kpi-value" style="color:${ kpis.isCharging ? '#00d4aa' : '#e8eaed' };">
          ${kpis.socPct != null ? Math.round(kpis.socPct) : '&mdash;'}
        </div>
        <div class="kpi-label">State of Charge</div>
        <div class="kpi-unit">%${ !state.has_soc_sensor ? ' <span style="color:#ff9800;font-size:9px;">manual</span>' : '' }</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${kpis.chargingPower != null ? kpis.chargingPower.toFixed(1) : '0.0'}</div>
        <div class="kpi-label">${ state.advisory_mode ? 'Optimal Power' : 'Charging Power' }</div>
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
        <div class="kpi-unit">&euro;</div>
      </div>
    </div>

    ${buildManualSocCard(state)}

    <div class="grid-2" style="margin-bottom:24px;align-items:start;">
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

      <div class="card">
        <div class="card-header">
          <span class="card-title">48h Forecast</span>
          <span style="font-size:11px;color:#6b7280;">SoC &middot; Power &middot; Price</span>
        </div>
        <div class="card-body">${buildForecastChart(state)}</div>
      </div>
    </div>

    ${buildChargingScheduleCard(state)}
    ${buildDepartureCard(state)}

    <div class="card">
      <div class="card-header"><span class="card-title">Solver Status</span></div>
      <div class="card-body" style="display:flex;gap:24px;flex-wrap:wrap;">
        <div>
          <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">OCP STATUS</div>
          <div style="font-family:monospace;font-size:14px;color:${
            kpis.ocpStatus === 'optimal' ? '#00d4aa' : kpis.ocpStatus === 'idle' ? '#9aa0a8' : '#f44336'
          };">${(kpis.ocpStatus || '&mdash;').toUpperCase()}</div>
        </div>
        <div>
          <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">SOLVE TIME</div>
          <div style="font-family:monospace;font-size:14px;color:#e8eaed;">${kpis.solveMs != null ? kpis.solveMs.toFixed(1) + ' ms' : '&mdash;'}</div>
        </div>
        <div>
          <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">CURRENT PRICE</div>
          <div style="font-family:monospace;font-size:14px;color:#81c784;">${kpis.priceNow != null ? formatPrice(kpis.priceNow) : '&mdash;'}</div>
        </div>
        <div>
          <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">AVG PRICE</div>
          <div style="font-family:monospace;font-size:14px;color:#9aa0a8;">${kpis.avgForecastPrice != null ? formatPrice(kpis.avgForecastPrice) : '&mdash;'}</div>
        </div>
      </div>
    </div>
  `;

  // ── Event listeners ────────────────────────────────────────────────────

  // Manual SoC slider + number sync
  const socSlider = container.querySelector('#soc-slider');
  const socNumber = container.querySelector('#soc-number-input');
  if (socSlider && socNumber) {
    socSlider.addEventListener('input', () => { socNumber.value = socSlider.value; });
    socNumber.addEventListener('input', () => { socSlider.value = socNumber.value; });
  }
  const setSocBtn = container.querySelector('#btn-set-soc');
  if (setSocBtn) {
    setSocBtn.addEventListener('click', async () => {
      const soc = parseFloat(socNumber?.value ?? '50');
      if (isNaN(soc) || soc < 0 || soc > 100) { showToast('Invalid SoC (0–100%)', 'error'); return; }
      setSocBtn.disabled = true; setSocBtn.textContent = 'Updating...';
      try {
        await conn.sendCommand('charging_assistant/set_soc', { soc_pct: soc });
        showToast(`SoC set to ${Math.round(soc)}%. Schedule updated.`);
        const newState = await conn.getState();
        renderOverview(container, newState, conn);
      } catch (e) {
        showToast('Failed to update SoC.', 'error');
        setSocBtn.disabled = false; setSocBtn.textContent = 'Update Schedule';
      }
    });
  }

  // Force charge / advisory
  const forceChargeBtn = container.querySelector('#btn-force-charge');
  if (forceChargeBtn) {
    forceChargeBtn.addEventListener('click', async () => {
      forceChargeBtn.disabled = true; forceChargeBtn.textContent = '...';
      try {
        await conn.sendCommand('charging_assistant/force_charge', { duration_minutes: 60 });
        showToast(state.advisory_mode ? 'Advisory schedule set to max power for 1h.' : 'Force charge activated for 1h.');
        const newState = await conn.getState();
        renderOverview(container, newState, conn);
      } catch (e) {
        showToast('Failed.', 'error');
        forceChargeBtn.disabled = false;
      }
    });
  }

  // Departure form
  const showFormBtn = container.querySelector('#btn-show-departure-form');
  const depForm     = container.querySelector('#departure-form');
  showFormBtn?.addEventListener('click', () => {
    depForm.style.display = depForm.style.display === 'none' ? 'block' : 'none';
  });
  container.querySelector('#btn-cancel-departure')?.addEventListener('click', () => {
    depForm.style.display = 'none';
  });
  container.querySelector('#btn-save-departure')?.addEventListener('click', async () => {
    const timeInput = container.querySelector('#dep-time-input');
    const socInput  = container.querySelector('#dep-soc-input');
    const isoTime   = timeInput ? new Date(timeInput.value).toISOString() : null;
    const targetSoc = socInput  ? parseFloat(socInput.value) : 80;
    if (!isoTime || isNaN(new Date(isoTime))) { showToast('Invalid departure time.', 'error'); return; }
    const saveBtn = container.querySelector('#btn-save-departure');
    saveBtn.disabled = true; saveBtn.textContent = 'Saving...';
    try {
      await conn.setDeparture(isoTime, targetSoc);
      showToast('Departure time saved.');
      const newState = await conn.getState();
      renderOverview(container, newState, conn);
    } catch (e) {
      showToast('Failed to save departure.', 'error');
      saveBtn.disabled = false; saveBtn.textContent = 'Save';
    }
  });
}
