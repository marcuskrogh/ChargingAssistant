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
          fill="rgba(244,67,54,0.10)"/>
    <rect x="${x1}" y="${yHi.toFixed(1)}" width="${w}" height="${(yLo - yHi).toFixed(1)}"
          fill="rgba(255,152,0,0.10)"/>
    <rect x="${x1}" y="${yLo.toFixed(1)}" width="${w}" height="${(yBottom - yLo).toFixed(1)}"
          fill="rgba(0,212,170,0.12)"/>
  `;
}

/**
 * Build a price line polyline plus optional charging-period markers.
 * @param {function(number): number} xPos - X coordinate for step index (typically bar centre)
 */
export function buildPriceLine(points, chargingIndices, xPos, yAt, prices) {
  if (points.length < 2) return '';
  let svg = `<polyline points="${points.join(' ')}" fill="none"
               stroke="#e8eaed" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  for (const i of chargingIndices) {
    const p = prices[i];
    if (isNaN(p)) continue;
    const cx = xPos(i);
    const cy = yAt(p);
    svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5" fill="#00d4aa" stroke="#0d1117" stroke-width="1"/>`;
  }
  return svg;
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
