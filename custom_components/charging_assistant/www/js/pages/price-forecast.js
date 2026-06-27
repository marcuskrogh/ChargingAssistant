/**
 * price-forecast.js
 * Electricity Price Forecast page — 48h bar chart, stats, charging windows.
 */

import { formatPrice, formatTime, buildTimeLabels, mean } from '../utils.js';

// ── Stats helper ───────────────────────────────────────────────────────────

function stddev(arr) {
  const m = mean(arr);
  if (m === null || arr.length < 2) return 0;
  const variance = arr.reduce((acc, v) => acc + (v - m) ** 2, 0) / arr.length;
  return Math.sqrt(variance);
}

// ── Price bar chart ────────────────────────────────────────────────────────

function buildPriceChart(prices, powerForecast, dtSeconds) {
  const n = prices.length;
  if (n === 0) return '<p style="color:#6b7280;font-size:12px;">No price data.</p>';

  const W = 580, H = 280;
  const padL = 48, padR = 12, padT = 16, padB = 36;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const avg = mean(prices) ?? 0;
  const sd  = stddev(prices);
  const lo  = avg - 0.5 * sd;
  const hi  = avg + 0.5 * sd;
  const maxP = Math.max(...prices) * 1.1 || 0.5;

  function barColor(p) {
    if (p >= hi) return '#f44336';
    if (p >= lo) return '#ff9800';
    return '#81c784';
  }

  function yAt(p) { return padT + chartH - (Math.max(0, p) / maxP) * chartH; }
  function xAt(i) { return padL + i * (chartW / n); }
  const barW = chartW / n;

  let yAxis = '';
  const yTicks = 5;
  for (let t = 0; t <= yTicks; t++) {
    const val = (t / yTicks) * maxP;
    const y   = yAt(val);
    yAxis += `<text x="${padL - 4}" y="${y.toFixed(1)}" font-size="9" fill="#6b7280"
                text-anchor="end" dominant-baseline="middle">${val.toFixed(2)}</text>
              <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"
                stroke="#363b44" stroke-width="0.5" stroke-dasharray="3,3"/>`;
  }

  const avgY = yAt(avg);
  const avgLine = `<line x1="${padL}" y1="${avgY.toFixed(1)}" x2="${W - padR}" y2="${avgY.toFixed(1)}"
                     stroke="#9aa0a8" stroke-width="1" stroke-dasharray="4,4" opacity="0.7"/>
                   <text x="${W - padR - 2}" y="${(avgY - 4).toFixed(1)}" font-size="9"
                     fill="#9aa0a8" text-anchor="end">avg</text>`;

  let bars = '';
  const labels = buildTimeLabels(n, dtSeconds);
  for (let i = 0; i < n; i++) {
    const p  = prices[i];
    const bx = xAt(i);
    const by = yAt(p);
    const bh = padT + chartH - by;
    const color = barColor(p);
    bars += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}"
              width="${(barW - 1).toFixed(1)}" height="${bh.toFixed(1)}"
              fill="${color}" rx="1" opacity="0.85"/>`;

    const pw = parseFloat(powerForecast[i]);
    if (!isNaN(pw) && pw > 0.05) {
      bars += `
        <defs>
          <pattern id="hatch-${i}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="4" stroke="rgba(0,212,170,0.6)" stroke-width="2"/>
          </pattern>
        </defs>
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}"
              width="${(barW - 1).toFixed(1)}" height="${bh.toFixed(1)}"
              fill="url(#hatch-${i})" rx="1"/>
      `;
    }
  }

  let xLabels = '';
  const step = Math.max(1, Math.round(n / 8));
  for (let i = 0; i < n; i += step) {
    const d   = new Date(labels[i]);
    const txt = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    const bx  = xAt(i) + barW / 2;
    xLabels += `<text x="${bx.toFixed(1)}" y="${H - 6}" font-size="9" fill="#6b7280" text-anchor="middle">${txt}</text>`;
  }

  const yLabel = `<text x="10" y="${(padT + chartH/2).toFixed(1)}" font-size="9" fill="#6b7280"
                    text-anchor="middle" transform="rotate(-90,10,${(padT + chartH/2).toFixed(1)})">€/kWh</text>`;

  const legend = `
    <rect x="${padL}" y="2" width="10" height="8" fill="#81c784" rx="1"/><text x="${padL+14}" y="9" font-size="9" fill="#9aa0a8">Low</text>
    <rect x="${padL+42}" y="2" width="10" height="8" fill="#ff9800" rx="1"/><text x="${padL+56}" y="9" font-size="9" fill="#9aa0a8">Med</text>
    <rect x="${padL+84}" y="2" width="10" height="8" fill="#f44336" rx="1"/><text x="${padL+98}" y="9" font-size="9" fill="#9aa0a8">High</text>
    <line x1="${padL+128}" y1="6" x2="${padL+138}" y2="6" stroke="rgba(0,212,170,0.6)" stroke-width="2"/>
    <text x="${padL+142}" y="9" font-size="9" fill="#9aa0a8">Charging</text>
  `;

  return `
    <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"
         style="width:100%;height:${H}px;display:block;">
      ${legend}
      ${yAxis}
      ${avgLine}
      ${bars}
      ${xLabels}
      ${yLabel}
    </svg>
  `;
}

// ── Charging windows detection ─────────────────────────────────────────────

function detectChargingWindows(powerForecast, priceForecast, dtSeconds) {
  const windows = [];
  let inWindow  = false;
  let start     = 0;
  const now     = Date.now();

  for (let i = 0; i <= powerForecast.length; i++) {
    const pw = parseFloat(powerForecast[i]);
    const charging = !isNaN(pw) && pw > 0.05;
    if (charging && !inWindow) {
      inWindow = true;
      start    = i;
    } else if (!charging && inWindow) {
      inWindow = false;
      const end      = i;
      const slicePrices = priceForecast.slice(start, end).map(Number).filter(v => !isNaN(v));
      const avgPrice    = mean(slicePrices) ?? 0;
      const energyKwh   = powerForecast.slice(start, end)
        .map(Number)
        .filter(v => !isNaN(v))
        .reduce((s, v) => s + v * (dtSeconds / 3600), 0);
      const startTime = new Date(now + start * dtSeconds * 1000);
      const endTime   = new Date(now + end   * dtSeconds * 1000);
      windows.push({
        startTime: startTime.toISOString(),
        endTime:   endTime.toISOString(),
        avgPrice,
        energyKwh,
        steps: end - start,
      });
    }
  }
  return windows;
}

// ── Main render ────────────────────────────────────────────────────────────

export function renderPriceForecast(container, state, conn) {
  const prices        = Array.isArray(state.price_forecast) ? state.price_forecast.map(Number).filter(v => !isNaN(v)) : [];
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const dtSeconds     = state.update_interval_s || 1800;

  const minP     = prices.length ? Math.min(...prices) : null;
  const maxP     = prices.length ? Math.max(...prices) : null;
  const avgP     = mean(prices);
  const currentP = prices[0] ?? null;

  let cheapestStart = null;
  if (prices.length >= 3) {
    let bestMean = Infinity;
    let bestIdx  = 0;
    for (let i = 0; i <= prices.length - 3; i++) {
      const m = (prices[i] + prices[i+1] + prices[i+2]) / 3;
      if (m < bestMean) { bestMean = m; bestIdx = i; }
    }
    cheapestStart = new Date(Date.now() + bestIdx * dtSeconds * 1000).toISOString();
  }

  const chargingWindows = detectChargingWindows(powerForecast, prices, dtSeconds);

  const windowsHtml = chargingWindows.length
    ? `<table class="schedule-table">
        <thead><tr>
          <th>Start</th><th>End</th><th>Avg Price</th><th>Energy (kWh)</th>
        </tr></thead>
        <tbody>
          ${chargingWindows.map(w => `
            <tr>
              <td>${formatTime(w.startTime)}</td>
              <td>${formatTime(w.endTime)}</td>
              <td style="color:#81c784;font-family:monospace;">${formatPrice(w.avgPrice)}</td>
              <td style="color:#4fc3f7;font-family:monospace;">${w.energyKwh.toFixed(2)} kWh</td>
            </tr>`).join('')}
        </tbody>
       </table>`
    : `<p style="color:#6b7280;font-size:13px;">No charging windows planned.</p>`;

  const noPriceBanner = prices.length === 0 ? `
    <div style="background:rgba(244,67,54,0.08);border:1px solid rgba(244,67,54,0.3);
                border-radius:8px;padding:14px 18px;margin-bottom:20px;
                display:flex;align-items:flex-start;gap:12px;">
      <span style="font-size:20px;line-height:1.2;">&#9888;</span>
      <div>
        <div style="font-weight:700;font-size:12px;color:#f44336;letter-spacing:0.08em;margin-bottom:5px;">
          NO PRICE DATA
        </div>
        <div style="font-size:12px;color:#9aa0a8;line-height:1.7;">
          No electricity price entity is configured. Go to the
          <strong style="color:#e8eaed;">Tuning</strong> page to set the electricity price entity,
          or open <strong style="color:#9aa0a8;">Settings &rarr; Devices &amp; Services &rarr; Charging Assistant &rarr; Configure</strong>.
          Smart charging is disabled until a price entity is provided.
        </div>
      </div>
    </div>` : '';

  container.innerHTML = `
    ${noPriceBanner}

    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;flex-wrap:wrap;gap:10px;">
      <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0;">Electricity Price Forecast</h2>
      ${ currentP != null
        ? `<div style="text-align:right;">
             <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;">CURRENT PRICE</div>
             <div style="font-family:monospace;font-size:22px;font-weight:700;color:#81c784;">${formatPrice(currentP)}</div>
           </div>`
        : '' }
    </div>

    <div class="kpi-grid" style="margin-bottom:24px;">
      <div class="kpi-card">
        <div class="kpi-value" style="color:#81c784;font-size:18px;">${minP != null ? formatPrice(minP) : '—'}</div>
        <div class="kpi-label">Min Price</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value" style="color:#f44336;font-size:18px;">${maxP != null ? formatPrice(maxP) : '—'}</div>
        <div class="kpi-label">Max Price</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value" style="font-size:18px;">${avgP != null ? formatPrice(avgP) : '—'}</div>
        <div class="kpi-label">Avg Price</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value" style="color:#00d4aa;font-size:18px;">${cheapestStart ? formatTime(cheapestStart) : '—'}</div>
        <div class="kpi-label">Cheapest Window</div>
      </div>
    </div>

    <div class="card" style="margin-bottom:24px;">
      <div class="card-header">
        <span class="card-title">Price Forecast</span>
        <span style="font-size:11px;color:#6b7280;">${prices.length} steps &middot; hatched = planned charging</span>
      </div>
      <div class="card-body">
        ${buildPriceChart(prices, powerForecast, dtSeconds)}
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <span class="card-title">Planned Charging Windows</span>
        <span style="font-size:11px;color:#6b7280;">${chargingWindows.length} window${ chargingWindows.length !== 1 ? 's' : ''}</span>
      </div>
      <div class="card-body">${windowsHtml}</div>
    </div>
  `;
}
