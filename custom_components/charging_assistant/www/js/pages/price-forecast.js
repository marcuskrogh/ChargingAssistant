/**
 * price-forecast.js
 * Electricity Price Forecast page — 48h bar chart, stats, charging windows.
 */

import { formatPrice, formatTime, buildTimeLabels, mean, currencySymbol } from '../utils.js';

// ── Stats helper ───────────────────────────────────────────────────────────

function stddev(arr) {
  const m = mean(arr);
  if (m === null || arr.length < 2) return 0;
  const variance = arr.reduce((acc, v) => acc + (v - m) ** 2, 0) / arr.length;
  return Math.sqrt(variance);
}

// ── Price bar chart ────────────────────────────────────────────────────────

function buildPriceChart(prices, powerForecast, dtSeconds, currency = '€') {
  const n = prices.length;
  if (n === 0) return '<p style="color:#6b7280;font-size:12px;">No price data.</p>';

  const validPrices = prices.filter(v => !isNaN(v));
  if (validPrices.length === 0) return '<p style="color:#6b7280;font-size:12px;">No price data.</p>';

  const W = 580, H = 360;
  const padL = 48, padR = 12, padT = 16, padB = 36;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const avg = mean(validPrices) ?? 0;
  const sd  = stddev(validPrices);
  const lo  = avg - 0.5 * sd;
  const hi  = avg + 0.5 * sd;
  const maxP = Math.max(...validPrices) * 1.1 || 0.5;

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
  for (let i = 0; i < n; i++) {
    const p  = prices[i];
    if (isNaN(p)) continue;
    const bx = xAt(i);
    const by = yAt(p);
    const bh = padT + chartH - by;
    const color = barColor(p);
    bars += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}"
              width="${(barW - 1).toFixed(1)}" height="${bh.toFixed(1)}"
              fill="${color}" rx="1" opacity="0.85"/>`;

    const pw = parseFloat(powerForecast[i]);
    if (!isNaN(pw) && pw > 0.05) {
      // Solid teal cap at the top of charging bars — clearly visible on mobile
      bars += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}"
                width="${(barW - 1).toFixed(1)}" height="4"
                fill="#00d4aa" rx="1"/>`;
    }
  }

  let xLabels = '';
  const labels = buildTimeLabels(n, dtSeconds);
  const step = Math.max(1, Math.round(n / 6));
  for (let i = 0; i < n; i += step) {
    const d   = new Date(labels[i]);
    const txt = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    const bx  = xAt(i) + barW / 2;
    xLabels += `<text x="${bx.toFixed(1)}" y="${H - 6}" font-size="9" fill="#6b7280" text-anchor="middle">${txt}</text>`;
  }

  const yLabel = `<text x="10" y="${(padT + chartH/2).toFixed(1)}" font-size="9" fill="#6b7280"
                    text-anchor="middle" transform="rotate(-90,10,${(padT + chartH/2).toFixed(1)})">${currency}/kWh</text>`;

  const legend = `
    <rect x="${padL}" y="2" width="10" height="8" fill="#81c784" rx="1"/><text x="${padL+14}" y="9" font-size="9" fill="#9aa0a8">Low</text>
    <rect x="${padL+42}" y="2" width="10" height="8" fill="#ff9800" rx="1"/><text x="${padL+56}" y="9" font-size="9" fill="#9aa0a8">Med</text>
    <rect x="${padL+84}" y="2" width="10" height="8" fill="#f44336" rx="1"/><text x="${padL+98}" y="9" font-size="9" fill="#9aa0a8">High</text>
    <rect x="${padL+128}" y="2" width="10" height="8" fill="#00d4aa" rx="1"/><text x="${padL+142}" y="9" font-size="9" fill="#9aa0a8">Charging</text>
  `;

  return `
    <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"
         style="width:100%;height:auto;display:block;">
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

// ── Day label helper ───────────────────────────────────────────────────────

function dayLabel(isoString) {
  const d = new Date(isoString);
  const now = new Date();
  const todayStr    = now.toDateString();
  const tomorrowStr = new Date(now.getTime() + 86400000).toDateString();
  if (d.toDateString() === todayStr)    return 'Today';
  if (d.toDateString() === tomorrowStr) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

// ── Main render ────────────────────────────────────────────────────────────

export function renderPriceForecast(container, state, conn) {
  const currency      = currencySymbol(state);
  const prices        = Array.isArray(state.price_forecast) ? state.price_forecast.map(Number) : [];
  const validPrices   = prices.filter(v => !isNaN(v));
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const dtSeconds     = state.update_interval_s || 1800;
  const unplugged     = !(state.plugged_in ?? state.car_connected);

  const minP     = validPrices.length ? Math.min(...validPrices) : null;
  const maxP     = validPrices.length ? Math.max(...validPrices) : null;
  const avgP     = mean(validPrices);
  const nowP     = (() => {
    const p = Number(state.price_now);
    return !isNaN(p) ? p : (validPrices.length ? validPrices[0] : null);
  })();

  let cheapestStart = null;
  if (validPrices.length >= 3) {
    let bestMean = Infinity;
    let bestIdx  = 0;
    for (let i = 0; i <= prices.length - 3; i++) {
      const slice = prices.slice(i, i + 3).filter(v => !isNaN(v));
      if (slice.length < 3) continue;
      const m = slice.reduce((a, b) => a + b, 0) / 3;
      if (m < bestMean) { bestMean = m; bestIdx = i; }
    }
    if (bestMean < Infinity) {
      cheapestStart = new Date(Date.now() + bestIdx * dtSeconds * 1000).toISOString();
    }
  }

  const chargingWindows = detectChargingWindows(powerForecast, prices, dtSeconds);
  const windowsTitle    = unplugged ? 'Recommended Plug-in Windows' : 'Planned Charging Windows';

  // ── No-price banner (compact left-bordered strip) ──────────────────────
  const noPriceBanner = validPrices.length === 0 ? `
    <div style="background:rgba(244,67,54,0.08);border-left:3px solid #f44336;border-radius:4px;padding:10px 14px;margin-bottom:16px;font-size:12px;color:#9aa0a8;">
      <strong style="color:#f44336;">No price data</strong> — configure a price entity in Settings &rarr; Devices &amp; Services &rarr; Charging Assistant &rarr; Configure.
      Once configured, electricity price forecasts stay available even when the car is not plugged in.
    </div>` : '';

  // ── Compact stats row ──────────────────────────────────────────────────
  const labelStyle = 'font-size:10px;color:#6b7280;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:3px;';
  const statsRow = `
    <div style="display:flex;gap:24px;flex-wrap:wrap;padding:16px 0;border-bottom:1px solid #363b44;border-top:1px solid #363b44;margin-bottom:20px;">
      <div>
        <div style="${labelStyle}">Min</div>
        <div style="font-family:monospace;font-size:16px;color:#4caf50;">${minP != null ? formatPrice(minP, currency) : '—'}</div>
      </div>
      <div>
        <div style="${labelStyle}">Now</div>
        <div style="font-family:monospace;font-size:18px;font-weight:600;color:#e8eaed;">${nowP != null ? formatPrice(nowP, currency) : '—'}</div>
      </div>
      <div>
        <div style="${labelStyle}">Avg</div>
        <div style="font-family:monospace;font-size:16px;color:#e8eaed;">${avgP != null ? formatPrice(avgP, currency) : '—'}</div>
      </div>
      <div>
        <div style="${labelStyle}">Max</div>
        <div style="font-family:monospace;font-size:16px;color:#f44336;">${maxP != null ? formatPrice(maxP, currency) : '—'}</div>
      </div>
      <div>
        <div style="${labelStyle}">Cheapest Window</div>
        <div style="font-family:monospace;font-size:14px;color:#00d4aa;">${cheapestStart ? formatTime(cheapestStart) : '—'}</div>
      </div>
    </div>`;

  // ── Pill-style charging windows ────────────────────────────────────────
  const windowsHtml = chargingWindows.length
    ? `<div style="display:flex;flex-direction:column;gap:8px;">
        ${chargingWindows.map(w => `
          <div style="display:flex;align-items:center;gap:12px;padding:10px 14px;background:var(--bg-elevated,#2a2f38);border-radius:4px;border-left:3px solid #00d4aa;">
            <div style="flex:1;">
              <div style="font-size:10px;color:#6b7280;">${dayLabel(w.startTime)}</div>
              <div style="font-family:monospace;font-size:14px;font-weight:600;color:#e8eaed;">${formatTime(w.startTime)} – ${formatTime(w.endTime)}</div>
            </div>
            <div style="font-size:11px;color:#9aa0a8;white-space:nowrap;">~${w.energyKwh.toFixed(2)} kWh</div>
            <div style="font-family:monospace;font-size:12px;color:#4caf50;white-space:nowrap;">${formatPrice(w.avgPrice, currency)}</div>
          </div>`).join('')}
      </div>`
    : unplugged
      ? `<p style="color:#6b7280;font-size:13px;">Plug in during these windows for lowest cost.</p>`
      : `<p style="color:#6b7280;font-size:13px;">No charging windows planned.</p>`;

  const chartHint = powerForecast.some(p => parseFloat(p) > 0.05)
    ? 'teal cap = planned charging'
    : (unplugged ? 'spot price forecast' : 'teal cap = planned charging');

  container.innerHTML = `
    ${noPriceBanner}

    <div style="margin-bottom:20px;">
      <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0 0 4px;">Electricity Price Forecast</h2>
      <p style="font-size:12px;color:#6b7280;margin:0;">Electricity spot price (${currency}/kWh)</p>
    </div>

    ${statsRow}

    <div class="card" style="margin-bottom:24px;">
      <div class="card-header">
        <span class="card-title">Price Forecast</span>
        <span style="font-size:11px;color:#6b7280;">${validPrices.length} steps &middot; ${chartHint}</span>
      </div>
      <div class="card-body">
        ${buildPriceChart(prices, powerForecast, dtSeconds, currency)}
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <span class="card-title">${windowsTitle}</span>
        <span style="font-size:11px;color:#6b7280;">${chargingWindows.length} window${ chargingWindows.length !== 1 ? 's' : ''}</span>
      </div>
      <div class="card-body">${windowsHtml}</div>
    </div>
  `;
}
