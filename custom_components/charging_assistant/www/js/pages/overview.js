/**
 * overview.js — EV status, KPIs, SoC gauge, forecast chart,
 * charging schedule table, departure setter, force-charge.
 *
 * WP2: Redesigned hero status section with new CSS classes from industrial.css.
 */

import { formatPrice, formatPower, formatEnergy, formatSoc, formatTime, buildTimeLabels, currencySymbol } from '../utils.js';
import { computeKpis } from '../kpi-engine.js';
import {
  CHART_FONT,
  CHART_TICK_COLOR,
  priceZoneThresholds,
  buildPriceZoneBackground,
  buildPriceStepLine,
  buildChargingBands,
  buildPriceChartLegend,
  buildSocTrajectoryChart,
  buildNowMarker,
  computeNowX,
  chargingIndices,
} from '../chart-helpers.js';

// ── Toast ──────────────────────────────────────────────────────────────────

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast toast--${type === 'success' ? 'success' : 'error'}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

// ── Advisory mode banner (compact, 2-line) ─────────────────────────────────

function buildAdvisoryBanner(state) {
  if (!state.advisory_mode) return '';
  const missingItems = [];
  if (!state.has_charger_entity)        missingItems.push('charger entity');
  if (!state.has_soc_sensor)            missingItems.push('SoC sensor');
  if (!state.has_car_connected_sensor)  missingItems.push('car connected sensor');
  const missingStr = missingItems.length ? ` Missing: ${missingItems.join(', ')}.` : '';
  return `
    <div class="banner-advisory">
      <span class="banner-advisory__icon">&#9889;</span>
      <div class="banner-advisory__body">
        <strong class="banner-advisory__title">Advisory mode</strong>${missingStr}
        Follow the charging schedule below.
        ${ !state.has_soc_sensor ? ' Set your current battery level in the card below.' : '' }
      </div>
    </div>
  `;
}

// ── Manual SoC input (shown when no SoC sensor configured) ─────────────────

function buildManualSocCard(state) {
  if (state.has_soc_sensor) return '';
  const currentSoc = Math.round(state.soc ?? 50);
  return `
    <div class="card card--manual-soc">
      <div class="card-header">
        <span class="card-title">Battery Level</span>
        <span class="manual-input-badge">MANUAL INPUT</span>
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

// ── SoC gauge SVG (kept for WP3 use, not rendered in main flow) ────────────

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
    <svg viewBox="0 0 220 200" xmlns="http://www.w3.org/2000/svg"
         style="width:260px;height:200px;display:block;margin:0 auto;">
      <path d="${arcPath(startAngle, startAngle + totalArc, R)}"
            fill="none" stroke="#363b44" stroke-width="${strokeW}" stroke-linecap="round"/>
      ${ soc > 0 ? `<path d="${arcPath(startAngle, socAngle, R)}"
            fill="none" stroke="${fillColor}" stroke-width="${strokeW}" stroke-linecap="round"/>` : '' }
      <path d="${tickPath(minAngle, R - strokeW - 2, R + 4)}" stroke="var(--alarm)" stroke-width="2.5" stroke-linecap="round"/>
      <path d="${tickPath(targetAngle, R - strokeW - 2, R + 4)}" stroke="var(--warning)" stroke-width="2.5" stroke-linecap="round"/>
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
      <line x1="${cx - 40}" y1="148" x2="${cx - 30}" y2="148" stroke="var(--alarm)" stroke-width="2"/>
      <text x="${cx - 26}" y="148" font-size="9" fill="#9aa0a8" dominant-baseline="middle">MIN</text>
      <line x1="${cx + 8}" y1="148" x2="${cx + 18}" y2="148" stroke="var(--warning)" stroke-width="2"/>
      <text x="${cx + 22}" y="148" font-size="9" fill="#9aa0a8" dominant-baseline="middle">TARGET</text>
    </svg>
  `;
}

// ── Stacked forecast charts (WP3) ──────────────────────────────────────────

function buildForecastChart(state) {
  const currency      = currencySymbol(state);
  const horizon       = state.horizon || 24;
  const socForecast   = Array.isArray(state.soc_forecast)   ? state.soc_forecast   : [];
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const dtSeconds     = state.update_interval_s || 1800;

  const n = Math.min(horizon, Math.max(socForecast.length, priceForecast.length, 1));
  if (n === 0) return '<p style="color:#6b7280;font-size:12px;">No forecast data.</p>';

  const W = 560, padR = 6;
  const padL = 44;
  const chartW = W - padL - padR;
  const barW   = chartW / n;

  function xLeft(i)   { return padL + i * barW; }
  function xRight(i)  { return padL + (i + 1) * barW; }
  function xCenter(i) { return padL + i * barW + barW / 2; }

  // Forecast index 0 corresponds to "now" (buildTimeLabels defaults to Date.now()
  // as its start). Place the NOW marker at the fractional index for the current
  // time mapped through the same xLeft/xRight pixel mapping the chart uses.
  const startMs = Date.now();
  const nowX = computeNowX({ startMs, stepSeconds: dtSeconds, n, xLeft, xRight });

  const prices   = priceForecast.slice(0, n).map(Number);
  const validPrices = prices.filter(v => !isNaN(v));
  const zones = validPrices.length ? priceZoneThresholds(validPrices) : null;
  const maxPrice = zones?.chartMax ?? 0.5;
  const avgPrice = validPrices.length ? validPrices.reduce((a, b) => a + b, 0) / validPrices.length : 0;
  const lo = zones?.lo ?? 0;
  const hi = zones?.hi ?? 0;

  // Shared X-axis time labels (rendered once, between the two charts)
  const timeLabels = buildTimeLabels(n, dtSeconds);
  const labelStep  = Math.max(1, Math.round(n / 6));
  let xLabels = '';
  for (let i = 0; i < n; i += labelStep) {
    const d   = new Date(timeLabels[i]);
    const txt = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    const isNewDay = d.getHours() === 0 && d.getMinutes() === 0;
    xLabels += `<text x="${xCenter(i).toFixed(1)}" y="16"
      font-size="${CHART_FONT.tick}" font-family="var(--font-mono)"
      fill="${isNewDay ? 'var(--text-secondary,#9aa0a8)' : CHART_TICK_COLOR}"
      text-anchor="middle" font-weight="${isNewDay ? '600' : '400'}">${txt}</text>`;
  }

  // ── Chart 1: Price line + zone background ───────────────────────────────
  const PH = 180, pPadT = 14, pPadB = 8;
  const pChartH = PH - pPadT - pPadB;

  function priceY(p) {
    return pPadT + pChartH - (Math.max(0, p) / (maxPrice || 1)) * pChartH;
  }

  const zoneBg = zones
    ? buildPriceZoneBackground(padL, W - padR, pPadT, pChartH, priceY, lo, hi)
    : '';

  const chargeIdx = chargingIndices(powerForecast, n);
  const chargingBands = buildChargingBands(chargeIdx, xLeft, xRight, pPadT, pPadT + pChartH);
  const priceLine = buildPriceStepLine(prices, xLeft, xRight, priceY, n);

  let yTicks = '';
  const yTickCount = 3;
  for (let t = 0; t <= yTickCount; t++) {
    const val = (t / yTickCount) * maxPrice;
    const y   = priceY(val);
    yTicks += `<text x="${(padL - 4).toFixed(1)}" y="${y.toFixed(1)}" font-size="${CHART_FONT.tick}"
                font-family="var(--font-mono)" fill="${CHART_TICK_COLOR}"
                text-anchor="end" dominant-baseline="middle">${val.toFixed(2)}</text>`;
  }

  const avgY    = priceY(avgPrice);
  const avgLine = validPrices.length
    ? `<line x1="${padL}" y1="${avgY.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${avgY.toFixed(1)}"
         stroke="var(--text-secondary,#9aa0a8)" stroke-width="1" stroke-dasharray="3,3" opacity="0.5"/>
       <text x="${(W - padR - 2).toFixed(1)}" y="${(avgY - 4).toFixed(1)}" font-size="${CHART_FONT.small}" fill="${CHART_TICK_COLOR}" text-anchor="end">avg</text>`
    : '';

  // NOW marker (dashed vertical line + label), drawn behind the price line.
  const priceNowMarker = buildNowMarker({
    nowX,
    yTop: pPadT,
    yBottom: pPadT + pChartH,
    xMin: padL,
    xMax: W - padR,
  });

  const priceSvg = `
    <div class="chart-mini" style="margin-bottom:0;">
      <div class="chart-mini__header">
        <span class="chart-mini__title">Price</span>
        <span class="chart-mini__subtitle">${currency}/kWh</span>
      </div>
      ${buildPriceChartLegend()}
      <svg class="chart-svg" viewBox="0 0 ${W} ${PH}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:${PH}px;display:block;overflow:visible;">
        ${zoneBg}${chargingBands}${yTicks}${priceNowMarker}${avgLine}${priceLine}
      </svg>
    </div>`;

  // Shared time axis between the two charts
  const axisH = 20;
  const axisSvg = `<svg class="chart-svg" viewBox="0 0 ${W} ${axisH}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:${axisH}px;display:block;">${xLabels}</svg>`;

  // ── Chart 2: SoC trajectory ─────────────────────────────────────────────
  const socSvg = buildSocTrajectoryChart({
    socForecast,
    powerForecast,
    n,
    xLeft,
    xRight,
    xCenter,
    minSocPct: state.min_soc_pct ?? 20,
    targetSocPct: state.target_soc_pct ?? 80,
    horizon,
    nowX,
    W,
    padL,
    padR,
  });

  return `<div class="chart-stack">${priceSvg}${axisSvg}${socSvg}</div>`;
}

// ── Charging schedule table (kept as fallback) ─────────────────────────────

function buildChargingScheduleCard(state) {
  const currency = currencySymbol(state);
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const dtSeconds = state.update_interval_s || 1800;
  const now = new Date();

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
        ${ b.avgPrice != null ? formatPrice(b.avgPrice, currency) : '&mdash;' }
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

// ── Charge Windows card (WP2 — visual pill layout) ─────────────────────────

function buildChargeWindowsCard(state, title = 'Upcoming Charge Windows') {
  const currency = currencySymbol(state);
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const dtSeconds = state.update_interval_s || 1800;
  const now = new Date();

  // Re-use same block-detection logic as buildChargingScheduleCard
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
      blocks.push({ startTime, endTime, avgPrice, energyKwh });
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

  if (powerForecast.length === 0) {
    return `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-header"><span class="card-title">${title}</span></div>
        <div class="card-body"><p style="font-size:12px;color:#6b7280;">No forecast data yet. Waiting for next update cycle...</p></div>
      </div>`;
  }

  if (blocks.length === 0) {
    return `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-header"><span class="card-title">${title}</span></div>
        <div class="card-body"><p style="font-size:12px;color:#6b7280;">No charging windows in the forecast. Battery may already be at target, or prices are uniformly high.</p></div>
      </div>`;
  }

  const SHOW_DEFAULT = 3;
  const visible = blocks.slice(0, SHOW_DEFAULT);
  const hidden  = blocks.slice(SHOW_DEFAULT);

  const renderWindow = (b, idx, hidden = false) => `
    <div class="charge-window${hidden ? ' charge-window--hidden' : ''}"
         data-window-idx="${idx}"
         style="${hidden ? 'display:none;' : ''}">
      <div style="flex:1">
        <div class="charge-window__day">${fmtDay(b.startTime)}</div>
        <div class="charge-window__time">${fmtTime(b.startTime)} &ndash; ${fmtTime(b.endTime)}</div>
      </div>
      <div class="charge-window__energy">~${b.energyKwh.toFixed(1)} kWh</div>
      <div class="charge-window__price">${b.avgPrice != null ? formatPrice(b.avgPrice, currency) : '&mdash;'}</div>
    </div>`;

  const visibleHtml  = visible.map((b, i) => renderWindow(b, i, false)).join('');
  const hiddenHtml   = hidden.map((b, i) => renderWindow(b, SHOW_DEFAULT + i, true)).join('');
  const moreBtn      = hidden.length > 0
    ? `<button class="toggle-link" id="btn-show-all-windows" style="margin-top:10px;">+${hidden.length} more</button>`
    : '';

  return `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <span class="card-title">${title}</span>
        <span style="font-size:11px;color:#9aa0a8;">${blocks.length} window${ blocks.length !== 1 ? 's' : '' }</span>
      </div>
      <div class="card-body">
        <div class="charge-windows">
          ${visibleHtml}
          ${hiddenHtml}
        </div>
        ${moreBtn}
      </div>
    </div>
  `;
}

// ── Departure inline card (WP2 — always-visible with inline edit) ──────────

function buildDepartureInline(state) {
  const depTime    = state.departure_time || null;
  const targetSoc  = state.target_soc_pct ?? 80;
  const carMaxSoc  = state.car_max_soc_pct ?? 100;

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
    return h > 0 ? `in ${h}h ${m}m` : `in ${m}m`;
  }

  function shortDepTime(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (isNaN(d)) return '';
      const time = d.toLocaleTimeString(undefined, { hour:'2-digit', minute:'2-digit', hour12:false });
      const day  = d.toLocaleDateString(undefined, { weekday:'short' });
      return `${time} ${day}`;
    } catch { return ''; }
  }

  const remaining = timeRemaining(depTime);
  const shortTime = shortDepTime(depTime);

  const depDisplay = depTime
    ? `<div class="departure-inline">
        <div style="flex:1">
          <div class="departure-inline__remaining">${remaining || ''}</div>
          <div class="departure-inline__time">${shortTime}</div>
        </div>
        <span class="departure-inline__target">&rarr; ${Math.round(targetSoc)}%</span>
      </div>`
    : `<div style="color:var(--text-dim,#9aa0a8);font-size:13px;">
        No departure set &mdash;
        <button class="toggle-link" id="btn-edit-departure-empty">Set departure time</button>
      </div>`;

  return `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <span class="card-title">Next Departure</span>
        <button class="btn-secondary btn-sm" id="btn-edit-departure">Edit</button>
      </div>
      <div class="card-body">
        ${depDisplay}
        <div id="departure-form" style="display:none;margin-top:16px;padding-top:16px;border-top:1px solid #363b44;">
          <div class="form-group">
            <label class="form-label">Departure time</label>
            <input type="datetime-local" class="form-input" id="dep-time-input" value="${toLocalInput(depTime)}">
          </div>
          <div class="form-group">
            <label class="form-label">Target SoC (%)</label>
            <input type="number" class="form-input" id="dep-soc-input" min="0" max="${carMaxSoc}" step="1" value="${Math.min(Math.round(targetSoc), carMaxSoc)}">
            ${ carMaxSoc < 100 ? `<div style="font-size:11px;color:var(--text-dim,#9aa0a8);margin-top:4px;">Car charge limit is set to ${carMaxSoc}%. To charge higher, update this in Tuning.</div>` : '' }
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

// ── System status box ──────────────────────────────────────────────────────

function buildSystemStatusCard(state) {
  const pluggedIn    = Boolean(state.plugged_in ?? state.car_connected);
  const carReachable = Boolean(state.car_reachable);
  const smartOn      = Boolean(state.system_enabled);
  const advisory     = Boolean(state.advisory_mode);
  const currency     = currencySymbol(state);
  const priceNow     = state.price_now != null ? formatPrice(state.price_now, currency) : null;

  const plugColor  = pluggedIn ? 'var(--accent)' : 'var(--warning)';
  const plugLabel  = pluggedIn ? 'PLUGGED IN' : 'NOT PLUGGED IN';
  const reachColor = carReachable ? '#00d4aa' : '#9aa0a8';
  const reachLabel = carReachable ? 'REACHABLE' : 'OFFLINE';
  const smartColor = smartOn ? '#00d4aa' : '#6b7280';
  const smartLabel = smartOn ? 'ON' : 'OFF';
  const advisoryNote = advisory
    ? 'schedule computed, no hardware control'
    : 'full automatic control when entities configured';

  function statusRow(label, value, color, showDot = true) {
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <span style="font-size:11px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#6b7280;">${label}</span>
        <span style="display:flex;align-items:center;gap:6px;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:600;color:${color};white-space:nowrap;">
          ${ showDot ? `<span style="width:7px;height:7px;border-radius:50%;background:${color};flex-shrink:0;"></span>` : '' }
          ${value}
        </span>
      </div>`;
  }

  return `
    <div style="background:rgba(0,212,170,0.06);border-left:3px solid #00d4aa;
                border-radius:4px;padding:12px 16px;margin-bottom:20px;">
      <div style="font-weight:700;font-size:11px;color:#e8eaed;letter-spacing:0.08em;margin-bottom:10px;">SYSTEM STATUS</div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${statusRow('Plug status', plugLabel, plugColor)}
        ${statusRow('Car data', reachLabel, reachColor)}
        ${statusRow('Smart charging', smartLabel, smartColor)}
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;">
          <span style="font-size:11px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#6b7280;flex-shrink:0;">Advisory mode</span>
          <span style="font-family:'JetBrains Mono',monospace;font-size:11px;text-align:right;color:#9aa0a8;line-height:1.5;">
            <strong style="color:var(${advisory ? '--warning' : '--text-primary'});">${advisory ? 'Yes' : 'No'}</strong>
            &mdash; ${advisoryNote}
          </span>
        </div>
        ${ priceNow ? statusRow('Electricity price', priceNow, '#e8eaed', false) : '' }
      </div>
    </div>
  `;
}

// ── Smart Charging power button (WP3) ──────────────────────────────────────

export function buildSmartChargingControl(state, _conn) {
  const enabled      = Boolean(state.system_enabled);
  const hasPrice     = Boolean(state.has_price_entity);
  const cannotEnable = !enabled && !hasPrice;
  const toggleClass  = enabled ? 'smart-charging-bar__toggle--on' : 'smart-charging-bar__toggle--off';
  const statusText   = enabled ? 'Smart charging on' : 'Smart charging off';
  const tooltip      = cannotEnable
    ? 'Configure an electricity price entity in Tuning to enable smart charging'
    : (enabled ? 'Tap to turn off smart charging' : 'Tap to turn on smart charging');

  return `
    <div class="smart-charging-bar">
      <span class="smart-charging-bar__label">Smart Charging</span>
      <button type="button"
              class="smart-charging-bar__toggle ${toggleClass}"
              id="smart-charging-power-btn"
              ${ cannotEnable ? 'disabled' : '' }
              title="${tooltip}"
              aria-label="${statusText}">
        ${ enabled ? 'ON' : 'OFF' }
      </button>
    </div>
  `;
}

function wireSmartChargingControl(container, state, conn, onUpdated) {
  const powerBtn = container.querySelector('#smart-charging-power-btn');
  if (!powerBtn) return;

  powerBtn.addEventListener('click', async () => {
    const nowEnabled = Boolean(state.system_enabled);
    const next       = !nowEnabled;

    if (next && !state.has_price_entity) {
      showToast('Configure an electricity price entity in Tuning to enable smart charging.', 'error');
      return;
    }

    powerBtn.disabled = true;
    try {
      const result = await conn.setSmartCharging(next);
      if (result == null) throw new Error('setSmartCharging failed');
      showToast(`Smart charging ${ next ? 'enabled' : 'disabled' }.`);
      const newState = await conn.getState();
      onUpdated(newState);
    } catch (e) {
      showToast('Failed to update smart charging.', 'error');
      powerBtn.disabled = !nowEnabled && !state.has_price_entity;
    }
  });
}

// ── Hero Status card (WP2) ─────────────────────────────────────────────────

function buildHeroStatus(state, kpis, conn) {
  const currency  = currencySymbol(state);
  const soc       = kpis.socPct;   // may be null when sensor is unavailable
  const minSoc    = kpis.minSocPct    ?? 20;
  const targetSoc = kpis.targetSocPct ?? 80;

  // SoC bar fill colour class
  const socFillClass = soc == null      ? ''
                     : soc < minSoc    ? 'soc-bar__fill--low'
                     : soc < targetSoc ? 'soc-bar__fill--medium'
                     : '';

  const minMarkerLeft    = `${Math.min(100, Math.max(0, minSoc))}%`;
  const targetMarkerLeft = `${Math.min(100, Math.max(0, targetSoc))}%`;
  const bandLeft         = minMarkerLeft;
  const bandWidth        = `${Math.max(0, Math.min(100, targetSoc) - Math.max(0, minSoc))}%`;
  const vehicleName      = (state.ev_name || 'EV').trim();

  // Mode strip content
  let modeClass  = 'mode-strip--idle';
  let modeLabel  = 'SMART IDLE';
  let modeDetail = '';

  if (!kpis.pluggedIn) {
    modeClass  = 'mode-strip--unplugged';
    modeLabel  = 'NOT PLUGGED IN';
    const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
    const dtSeconds = state.update_interval_s || 1800;
    const now = new Date();
    const nextChargeIdx = powerForecast.findIndex(p => p > 0.01);
    if (nextChargeIdx >= 0) {
      const nextStart = new Date(now.getTime() + nextChargeIdx * dtSeconds * 1000);
      const timeStr   = nextStart.toLocaleTimeString(undefined, { hour:'2-digit', minute:'2-digit', hour12:false });
      modeDetail = `Next charge window: ${timeStr}`;
    } else {
      modeDetail = 'Schedule ready — plug in to start charging';
    }
  } else if (kpis.forceCharging) {
    modeClass = 'mode-strip--charging';
    modeLabel = 'FORCE CHARGING';
    // Estimate remaining force-charge time from departure or fixed 60m window
    modeDetail = 'Active &mdash; override in effect';
  } else if (state.advisory_mode) {
    modeClass  = 'mode-strip--advisory';
    modeLabel  = 'ADVISORY MODE';
    modeDetail = 'Follow the schedule below';
  } else if (!kpis.systemEnabled) {
    modeClass  = 'mode-strip--manual';
    modeLabel  = 'MANUAL CONTROL';
    modeDetail = 'Smart charging disabled';
  } else if (kpis.isCharging) {
    modeClass = 'mode-strip--charging';
    modeLabel = 'CHARGING';
    const pwrStr = kpis.chargingPower != null ? ` &middot; ${kpis.chargingPower.toFixed(1)} kW` : '';
    const etaStr = kpis.estimatedFullTime
      ? ` &middot; Est. full by ${new Date(kpis.estimatedFullTime).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',hour12:false})}`
      : '';
    modeDetail = pwrStr || etaStr ? `${pwrStr}${etaStr}`.replace(/^ &middot; /, '') : '';
  } else {
    // Smart idle — look for next charge window
    modeClass  = 'mode-strip--idle';
    modeLabel  = 'SMART IDLE';
    // Try to get next charge window start from power_forecast
    const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
    const dtSeconds = state.update_interval_s || 1800;
    const now = new Date();
    const nextChargeIdx = powerForecast.findIndex(p => p > 0.01);
    if (nextChargeIdx >= 0) {
      const nextStart = new Date(now.getTime() + nextChargeIdx * dtSeconds * 1000);
      const timeStr   = nextStart.toLocaleTimeString(undefined, { hour:'2-digit', minute:'2-digit', hour12:false });
      modeDetail = `Next charge window: ${timeStr}`;
    } else {
      modeDetail = 'Waiting for optimal price window';
    }
  }

  // Secondary metrics
  const chargingPowerStr = (kpis.chargingPower != null && kpis.chargingPower > 0)
    ? `${kpis.chargingPower.toFixed(1)} kW`
    : '&mdash;';

  let departureStr = '&mdash;';
  if (kpis.departureTime) {
    try {
      const d = new Date(kpis.departureTime);
      if (!isNaN(d)) {
        const time = d.toLocaleTimeString(undefined, { hour:'2-digit', minute:'2-digit', hour12:false });
        const day  = d.toLocaleDateString(undefined, { weekday:'short' });
        departureStr = `${time} ${day}`;
      }
    } catch { /* ignore */ }
  }

  const targetSocStr = `${Math.round(targetSoc)}%`;

  const priceStr = kpis.priceNow != null ? formatPrice(kpis.priceNow, currency) : null;

  // Force-charge button (inline in hero, only when plugged in)
  const forceBtn = kpis.pluggedIn
    ? (kpis.forceCharging
        ? `<button class="btn-danger btn-sm" id="btn-force-charge">&#9889; FORCE CHARGING ACTIVE</button>`
        : `<button class="btn-secondary btn-sm" id="btn-force-charge">&#9889; ${state.advisory_mode ? 'Force Advisory 1h' : 'Force Charge 1h'}</button>`)
    : '';

  return `
    <div class="hero-status" style="margin-bottom:16px;">
      <div class="hero-status__header">
        <span class="hero-status__vehicle">${vehicleName}</span>
      </div>
      <!-- Large SoC number -->
      <div class="hero-status__soc-display">
        <span class="hero-status__soc-value" style="${!kpis.pluggedIn && soc != null ? 'color:#6b7280;' : ''}">${soc != null ? Math.round(soc) : '&mdash;'}</span>
        <span class="hero-status__soc-unit">%${ !state.has_soc_sensor ? '<span class="text-amber" style="font-size:11px;margin-left:4px;">manual</span>' : '' }${ !kpis.pluggedIn && soc != null ? '<span class="text-dim" style="font-size:10px;margin-left:6px;">last reading</span>' : '' }</span>
      </div>

      ${ soc != null ? `
      <!-- Allowed charge range band (min → target) -->
      <div class="soc-bar" style="margin-bottom:4px;">
        <div class="soc-bar__band" style="left:${bandLeft};width:${bandWidth};" title="Allowed charge range: ${Math.round(minSoc)}% – ${Math.round(targetSoc)}%"></div>
        <div class="soc-bar__fill ${socFillClass}" style="width:${Math.max(0,Math.min(100,soc)).toFixed(1)}%;${ !kpis.pluggedIn ? 'background:#4a5058;' : '' }"></div>
        <div class="soc-bar__marker soc-bar__marker--min" style="left:${minMarkerLeft};" title="Min SoC: ${Math.round(minSoc)}%"></div>
        <div class="soc-bar__marker soc-bar__marker--target" style="left:${targetMarkerLeft};" title="Target SoC: ${Math.round(targetSoc)}%"></div>
      </div>
      <div class="soc-bar__labels">
        <span class="soc-bar__label soc-bar__label--min">Min ${Math.round(minSoc)}%</span>
        <span class="soc-bar__label" style="color:var(--accent);">Charge range</span>
        <span class="soc-bar__label soc-bar__label--target">Target ${Math.round(targetSoc)}%</span>
      </div>` : '' }

      <!-- Mode strip + smart charging toggle -->
      <div class="hero-mode-row">
        <div class="mode-strip ${modeClass}">
          <span class="mode-strip__label">${modeLabel}</span>
          ${ modeDetail ? `<span class="mode-strip__detail">${modeDetail}</span>` : '' }
        </div>
        ${buildSmartChargingControl(state, conn)}
      </div>

      <!-- Secondary metrics row -->
      <div class="hero-status__metrics">
        ${ kpis.pluggedIn ? `
        <div class="hero-metric">
          <div class="hero-metric__value">${chargingPowerStr}</div>
          <div class="hero-metric__label">Charging Power</div>
        </div>` : '' }
        ${ priceStr ? `
        <div class="hero-metric">
          <div class="hero-metric__value" style="font-size:15px;">${priceStr}</div>
          <div class="hero-metric__label">Electricity Price</div>
        </div>` : '' }
        <div class="hero-metric">
          <div class="hero-metric__value" style="font-size:15px;">${departureStr}</div>
          <div class="hero-metric__label">Next Departure</div>
        </div>
        <div class="hero-metric">
          <div class="hero-metric__value">${targetSocStr}</div>
          <div class="hero-metric__label">Target SoC</div>
        </div>
      </div>
    </div>

    <!-- Session details (collapsible) -->
    <div style="margin-bottom:16px;">
      <button class="toggle-link" id="btn-toggle-session">Session details &#9660;</button>
      <div id="session-details-panel" style="display:none;margin-top:10px;">
        <div class="session-kpi-row">
          <div class="session-kpi">
            <div class="session-kpi__value">${kpis.sessionEnergy != null ? kpis.sessionEnergy.toFixed(1) : '0.0'} <span style="font-size:12px;font-weight:400;">kWh</span></div>
            <div class="session-kpi__label">${kpis.pluggedIn ? 'Session Energy' : 'Last Session Energy'}</div>
          </div>
          <div class="session-kpi">
            <div class="session-kpi__value">${kpis.sessionCost != null ? kpis.sessionCost.toFixed(2) : '0.00'} <span style="font-size:12px;font-weight:400;">${currency}</span></div>
            <div class="session-kpi__label">${kpis.pluggedIn ? 'Session Cost' : 'Last Session Cost'}</div>
          </div>
          ${ forceBtn ? `<div class="session-kpi" style="align-self:flex-end;">${forceBtn}</div>` : '' }
        </div>
      </div>
    </div>
  `;
}

// ── Main render ────────────────────────────────────────────────────────────

export function renderOverview(container, state, conn) {
  const kpis = computeKpis(state);
  const unplugged = !kpis.pluggedIn;

  container.innerHTML = `
    ${buildAdvisoryBanner(state)}
    ${buildHeroStatus(state, kpis, conn)}
    ${buildManualSocCard(state)}
    ${buildSystemStatusCard(state)}

    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <span class="card-title">Price and Charging Plan</span>
        <span style="font-size:11px;color:#6b7280;">${unplugged ? 'Electricity price &amp; when to plug in' : 'Price &amp; Charging Plan'}</span>
      </div>
      <div class="card-body">${buildForecastChart(state)}</div>
    </div>

    ${buildChargeWindowsCard(state, unplugged ? 'Best Charge Windows' : 'Upcoming Charge Windows')}
    ${buildDepartureInline(state)}
  `;

  // ── Event listeners ────────────────────────────────────────────────────

  wireSmartChargingControl(container, state, conn, (newState) => {
    renderOverview(container, newState, conn);
  });

  // Session details toggle
  const sessionToggleBtn = container.querySelector('#btn-toggle-session');
  const sessionPanel     = container.querySelector('#session-details-panel');
  sessionToggleBtn?.addEventListener('click', () => {
    const open = sessionPanel.style.display !== 'none';
    sessionPanel.style.display = open ? 'none' : 'block';
    sessionToggleBtn.textContent = open ? 'Session details ▾' : 'Session details ▴';
  });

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

  // Force charge button
  const forceChargeBtn = container.querySelector('#btn-force-charge');
  if (forceChargeBtn) {
    forceChargeBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const isActive = kpis.forceCharging;
      forceChargeBtn.disabled = true; forceChargeBtn.textContent = '...';
      try {
        if (isActive) {
          await conn.sendCommand('charging_assistant/cancel_force_charge', {});
          showToast(state.advisory_mode ? 'Advisory override cancelled.' : 'Force charge cancelled.');
        } else {
          await conn.sendCommand('charging_assistant/force_charge', { duration_minutes: 60 });
          showToast(state.advisory_mode ? 'Advisory schedule set to max power for 1h.' : 'Force charge activated for 1h.');
        }
        const sessionPanelOpen = sessionPanel?.style.display !== 'none';
        const newState = await conn.getState();
        renderOverview(container, newState, conn);
        if (sessionPanelOpen) {
          const newPanel = container.querySelector('#session-details-panel');
          const newToggleBtn = container.querySelector('#btn-toggle-session');
          if (newPanel) newPanel.style.display = 'block';
          if (newToggleBtn) newToggleBtn.textContent = 'Session details ▴';
        }
      } catch (e) {
        showToast('Failed.', 'error');
        forceChargeBtn.disabled = false;
      }
    });
  }

  // Departure form toggle — Edit button (when departure is already set)
  const depForm = container.querySelector('#departure-form');
  const editDepBtn = container.querySelector('#btn-edit-departure');
  editDepBtn?.addEventListener('click', () => {
    depForm.style.display = depForm.style.display === 'none' ? 'block' : 'none';
  });

  // Departure form toggle — "Set departure time" link (when no departure set)
  const editDepEmptyBtn = container.querySelector('#btn-edit-departure-empty');
  editDepEmptyBtn?.addEventListener('click', () => {
    if (depForm) depForm.style.display = depForm.style.display === 'none' ? 'block' : 'none';
  });

  // Departure form cancel
  container.querySelector('#btn-cancel-departure')?.addEventListener('click', () => {
    if (depForm) depForm.style.display = 'none';
  });

  // Departure form save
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

  // Charge windows "+N more" toggle
  const showAllWindowsBtn = container.querySelector('#btn-show-all-windows');
  if (showAllWindowsBtn) {
    let windowsExpanded = false;
    showAllWindowsBtn.addEventListener('click', () => {
      windowsExpanded = !windowsExpanded;
      const hiddenWindows = container.querySelectorAll('.charge-window--hidden');
      hiddenWindows.forEach(el => {
        el.style.display = windowsExpanded ? 'flex' : 'none';
      });
      showAllWindowsBtn.textContent = windowsExpanded
        ? 'Show less'
        : `+${hiddenWindows.length} more`;
    });
  }
}
