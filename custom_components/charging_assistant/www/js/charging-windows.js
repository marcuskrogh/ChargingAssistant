/**
 * charging-windows.js — detect contiguous charging blocks from MPC forecasts.
 */

/**
 * @param {number[]} powerForecast
 * @param {number[]} priceForecast
 * @param {number} dtSeconds
 * @param {number} anchorMs
 * @param {object} [opts]
 * @param {number} [opts.powerThreshold] minimum kW to count as charging
 * @returns {Array<{startTime: Date, endTime: Date, avgPrice: number|null, energyKwh: number}>}
 */
export function detectChargingBlocks(
  powerForecast,
  priceForecast,
  dtSeconds,
  anchorMs,
  { powerThreshold = 0.01 } = {},
) {
  const blocks = [];
  let inBlock = false;
  let blockStart = 0;

  for (let i = 0; i <= powerForecast.length; i++) {
    const charging = i < powerForecast.length && Number(powerForecast[i]) > powerThreshold;
    if (charging && !inBlock) {
      inBlock = true;
      blockStart = i;
    } else if (!charging && inBlock) {
      inBlock = false;
      const startTime = new Date(anchorMs + blockStart * dtSeconds * 1000);
      const endTime = new Date(anchorMs + i * dtSeconds * 1000);
      const bPrices = priceForecast.slice(blockStart, i).map(Number).filter((v) => !Number.isNaN(v));
      const bPowers = powerForecast.slice(blockStart, i).map(Number).filter((v) => !Number.isNaN(v));
      const avgPrice = bPrices.length
        ? bPrices.reduce((a, b) => a + b, 0) / bPrices.length
        : null;
      const energyKwh = bPowers.reduce((a, p) => a + p * dtSeconds / 3600, 0);
      blocks.push({ startTime, endTime, avgPrice, energyKwh });
    }
  }

  return blocks;
}

/**
 * @param {Date|string} dateOrIso
 * @param {Date} [now]
 */
export function formatDayLabel(dateOrIso, now = new Date()) {
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  const isToday = (date) => date.toDateString() === now.toDateString();
  const isTomorrow = (date) => {
    const t = new Date(now);
    t.setDate(t.getDate() + 1);
    return date.toDateString() === t.toDateString();
  };
  if (isToday(d)) return 'Today';
  if (isTomorrow(d)) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
