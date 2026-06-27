/**
 * chart-helpers.js
 * Shared price-chart utilities for overview and price-forecast pages.
 */

/** Chart label font sizes (viewBox units — scale with the SVG). */
export const CHART_FONT = {
  tick: 13,
  axis: 12,
  small: 11,
  legend: 12,
};

/**
 * Compute cheap / normal / expensive price thresholds from a price series.
 * Uses min–max percentile bands (bottom third = cheap, middle = normal, top = expensive).
 */
export function priceZoneThresholds(validPrices) {
  const minPrice = Math.min(...validPrices);
  const maxPrice = Math.max(...validPrices);
  const range = maxPrice - minPrice || 1;
  return {
    minPrice,
    maxPrice,
    lo: minPrice + range * 0.33,
    hi: minPrice + range * 0.66,
    chartMax: maxPrice * 1.08 || 0.5,
  };
}

/**
 * Build horizontal background bands for cheap (teal), normal (yellow), expensive (red).
 */
export function buildPriceZoneBackground(x1, x2, padT, chartH, yAt, lo, hi) {
  const yLo = yAt(lo);
  const yHi = yAt(hi);
  const yBottom = padT + chartH;
  const w = x2 - x1;
  return `
    <rect x="${x1}" y="${padT}" width="${w}" height="${(yHi - padT).toFixed(1)}"
          fill="var(--chart-zone-expensive)"/>
    <rect x="${x1}" y="${yHi.toFixed(1)}" width="${w}" height="${(yLo - yHi).toFixed(1)}"
          fill="var(--chart-zone-normal)"/>
    <rect x="${x1}" y="${yLo.toFixed(1)}" width="${w}" height="${(yBottom - yLo).toFixed(1)}"
          fill="var(--chart-zone-cheap)"/>
  `;
}

/**
 * Build a piecewise-constant (step) price line.
 * Horizontal segment per interval; vertical jump at boundaries.
 */
export function buildPriceStepLine(prices, xLeft, xRight, yAt, n) {
  let d = '';
  let drawing = false;

  for (let i = 0; i < n; i++) {
    const p = prices[i];
    if (isNaN(p)) {
      drawing = false;
      continue;
    }
    const xl = xLeft(i);
    const xr = xRight(i);
    const y = yAt(p);

    if (!drawing) {
      d += `${d ? ' ' : ''}M ${xl.toFixed(1)} ${y.toFixed(1)} H ${xr.toFixed(1)}`;
      drawing = true;
    } else {
      d += ` V ${y.toFixed(1)} H ${xr.toFixed(1)}`;
    }
  }

  if (!d) return '';
  return `<path d="${d}" fill="none" stroke="var(--chart-price-line,#8fb8ad)" stroke-width="2"/>`;
}

/**
 * Shade charging intervals with a subtle teal band behind the price line.
 */
export function buildChargingBands(indices, xLeft, xRight, yTop, yBottom) {
  if (!indices.length) return '';
  const h = yBottom - yTop;
  let svg = '';
  for (const i of indices) {
    const xl = xLeft(i);
    const w = xRight(i) - xl;
    svg += `<rect x="${xl.toFixed(1)}" y="${yTop.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"
              fill="var(--chart-charging-highlight)"/>`;
  }
  return svg;
}

/**
 * HTML legend row for price charts (Price line, charging windows, zone bands).
 */
export function buildPriceChartLegend() {
  return `
    <div class="chart-legend">
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--line" aria-hidden="true"></span>Price
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--charging" aria-hidden="true"></span>Charging window
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--zone-cheap" aria-hidden="true"></span>Cheap
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--zone-normal" aria-hidden="true"></span>Normal
      </span>
      <span class="chart-legend__item">
        <span class="chart-legend__swatch chart-legend__swatch--zone-expensive" aria-hidden="true"></span>Expensive
      </span>
    </div>`;
}

/**
 * Collect indices where charging power exceeds threshold.
 */
export function chargingIndices(powerForecast, n, threshold = 0.05) {
  const indices = [];
  for (let i = 0; i < n; i++) {
    const pw = parseFloat(powerForecast[i]);
    if (!isNaN(pw) && pw > threshold) indices.push(i);
  }
  return indices;
}

/**
 * Build the battery SoC trajectory mini-chart (overview stacked forecast).
 * Y-axis at 0 / min / target / 100 %, reference lines, charging bands, filled trajectory.
 */
export function buildSocTrajectoryChart({
  socForecast,
  powerForecast,
  n,
  xLeft,
  xRight,
  xCenter,
  minSocPct,
  targetSocPct,
  horizon,
  W = 560,
  padL = 44,
  padR = 6,
}) {
  const SH = 200;
  const sPadT = 16;
  const sPadB = 12;
  const sChartH = SH - sPadT - sPadB;
  const chartBottom = sPadT + sChartH;

  function socY(pct) {
    return sPadT + sChartH - (Math.max(0, Math.min(100, pct)) / 100) * sChartH;
  }

  const socPts = [];
  for (let i = 0; i < n; i++) {
    const s = parseFloat(socForecast[i]);
    if (!isNaN(s)) socPts.push(`${xCenter(i).toFixed(1)},${socY(s).toFixed(1)}`);
  }
  if (socPts.length < 2) return '';

  const chargeIdx = chargingIndices(powerForecast, n);
  const chargingBands = buildChargingBands(chargeIdx, xLeft, xRight, sPadT, chartBottom);

  const firstX = xCenter(0);
  const lastX = xCenter(socPts.length - 1);
  const trajectoryFill = `<polygon points="${firstX.toFixed(1)},${chartBottom.toFixed(1)} ${socPts.join(' ')} ${lastX.toFixed(1)},${chartBottom.toFixed(1)}"
      fill="var(--chart-soc)" fill-opacity="0.12" stroke="none"/>`;
  const trajectoryLine = `<polyline points="${socPts.join(' ')}" fill="none"
      stroke="var(--chart-soc)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;

  const minY = socY(minSocPct);
  const tgtY = socY(targetSocPct);
  const refLines = `
    <line x1="${padL}" y1="${minY.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${minY.toFixed(1)}"
          stroke="var(--alarm)" stroke-width="1.75" stroke-dasharray="5,4"/>
    <text x="${(padL - 6).toFixed(1)}" y="${minY.toFixed(1)}" font-size="${CHART_FONT.axis}"
          fill="var(--alarm)" text-anchor="end" dominant-baseline="middle">Min ${Math.round(minSocPct)}%</text>
    <line x1="${padL}" y1="${tgtY.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${tgtY.toFixed(1)}"
          stroke="var(--warning)" stroke-width="1.75" stroke-dasharray="5,4"/>
    <text x="${(padL - 6).toFixed(1)}" y="${tgtY.toFixed(1)}" font-size="${CHART_FONT.axis}"
          fill="var(--warning)" text-anchor="end" dominant-baseline="middle">Target ${Math.round(targetSocPct)}%</text>`;

  const tickValues = [...new Set([0, minSocPct, targetSocPct, 100])].sort((a, b) => a - b);
  let yTicks = '';
  for (const pct of tickValues) {
    const y = socY(pct);
    yTicks += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${y.toFixed(1)}"
                 stroke="var(--border)" stroke-width="1" opacity="0.35"/>`;
    if (pct !== minSocPct && pct !== targetSocPct) {
      yTicks += `<text x="${(padL - 6).toFixed(1)}" y="${y.toFixed(1)}" font-size="${CHART_FONT.tick}"
                   fill="var(--text-dim)" text-anchor="end" dominant-baseline="middle">${Math.round(pct)}%</text>`;
    }
  }

  const horizonLabel = horizon ? `${horizon}h forecast` : 'Forecast';

  return `
    <div class="chart-mini chart-mini--soc">
      <div class="chart-mini__header">
        <span class="chart-mini__title">Battery Level</span>
        <span class="chart-mini__subtitle">${horizonLabel}</span>
      </div>
      <svg class="chart-svg chart-svg--soc" viewBox="0 0 ${W} ${SH}" xmlns="http://www.w3.org/2000/svg"
           style="width:100%;height:${SH}px;display:block;overflow:visible;">
        ${chargingBands}${yTicks}${refLines}${trajectoryFill}${trajectoryLine}
      </svg>
    </div>`;
}
