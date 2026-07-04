/**
 * utils.js
 * Shared formatting and utility helpers for the Charging Assistant panel.
 */

// ── Formatting ─────────────────────────────────────────────────────────────

/**
 * Resolve the per-kWh currency label for display.
 * ISO codes (e.g. DKK, SEK) are shown as-is; Scandinavian kr gets a trailing period.
 * @param {string} currency
 * @returns {string} e.g. 'kr.', 'DKK', '€'
 */
export function priceCurrencyLabel(currency = '€') {
  const cur = String(currency || '€').trim();
  if (/^[A-Z]{3}$/.test(cur)) return cur;
  if (cur === 'kr') return 'kr.';
  return cur;
}

/**
 * Format an electricity price.
 * @param {number} value   - Price value
 * @param {string} currency - Currency symbol or ISO code (default '€')
 * @returns {string} e.g. '1.23 kr./kWh' or '1.23 DKK/kWh'
 */
export function formatPrice(value, currency = '€') {
  const num = parseFloat(value);
  if (isNaN(num)) return '—';
  return `${num.toFixed(2)} ${priceCurrencyLabel(currency)}/kWh`;
}

/**
 * Format a power value in kilowatts.
 * @param {number} kw
 * @returns {string} e.g. '7.4 kW'
 */
export function formatPower(kw) {
  const num = parseFloat(kw);
  if (isNaN(num)) return '—';
  return num.toFixed(1) + ' kW';
}

/**
 * Format an energy value in kilowatt-hours.
 * @param {number} kwh
 * @returns {string} e.g. '23.4 kWh'
 */
export function formatEnergy(kwh) {
  const num = parseFloat(kwh);
  if (isNaN(num)) return '—';
  return num.toFixed(1) + ' kWh';
}

/**
 * Format a state-of-charge percentage.
 * @param {number} pct - 0–100
 * @returns {string} e.g. '80%'
 */
export function formatSoc(pct) {
  const num = parseFloat(pct);
  if (isNaN(num)) return '—';
  return Math.round(num) + '%';
}

/**
 * Format an ISO datetime string as a local HH:MM time.
 * @param {string} isoStr
 * @returns {string} e.g. '14:30'
 */
export function formatTime(isoStr) {
  if (!isoStr) return '—';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '—';
  }
}

/**
 * Format a duration in seconds as a human-readable string.
 * @param {number} seconds
 * @returns {string} e.g. '2h 30m' or '45m' or '30s'
 */
export function formatDuration(seconds) {
  const num = Math.round(parseFloat(seconds));
  if (isNaN(num) || num < 0) return '—';
  if (num === 0) return '0m';
  const h = Math.floor(num / 3600);
  const m = Math.floor((num % 3600) / 60);
  const s = num % 60;
  const parts = [];
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  if (s > 0 && h === 0) parts.push(`${s}s`);
  return parts.join(' ') || '0s';
}

/**
 * Format a cost value in a given currency.
 * @param {number} value
 * @param {string} currency
 * @returns {string} e.g. '€1.23'
 */
export function formatCost(value, currency = '€') {
  const num = parseFloat(value);
  if (isNaN(num)) return '—';
  return `${currency}${num.toFixed(2)}`;
}

/**
 * Resolve the currency symbol from panel state (falls back to €).
 * @param {Object} state
 * @returns {string}
 */
export function currencySymbol(state) {
  if (state && typeof state.currency === 'string' && state.currency.trim()) {
    return state.currency.trim();
  }
  return '€';
}

// ── Time label generation ──────────────────────────────────────────────────

/**
 * Today's local calendar date as YYYY-MM-DD (for schedule skip dates).
 * @returns {string}
 */
export function dateStrFromDate(d) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

export function todayDateStr() {
  return dateStrFromDate(new Date());
}

/**
 * Anchor time (ms since epoch) for forecast index 0.
 *
 * The backend snaps the MPC horizon to a fixed wall-clock grid (00:00,
 * 00:15, 00:30, ...) and reports that boundary as `state.plan_start`.
 * Every chart/KPI that converts a forecast array index into a timestamp
 * must use this anchor instead of `Date.now()`, otherwise the plotted
 * times drift away from the real price/departure grid whenever the panel
 * is rendered some time after the last coordinator update.
 *
 * @param {object} state - panel state, expected to carry `plan_start` (ISO string).
 * @returns {number} ms since epoch
 */
export function forecastAnchorMs(state) {
  const raw = state?.plan_start;
  if (raw) {
    const parsed = Date.parse(raw);
    if (!isNaN(parsed)) return parsed;
  }
  return Date.now();
}

/**
 * Build an array of ISO datetime strings for chart x-axis labels.
 *
 * @param {number} horizon     - Number of time steps
 * @param {number} dtSeconds   - Step duration in seconds
 * @param {Date|string|null} startTime - Start of the horizon (default: now)
 * @returns {string[]}
 */
export function buildTimeLabels(horizon, dtSeconds, startTime = null) {
  const start = startTime ? new Date(startTime) : new Date();
  const labels = [];
  for (let i = 0; i < horizon; i++) {
    const t = new Date(start.getTime() + i * dtSeconds * 1000);
    labels.push(t.toISOString());
  }
  return labels;
}

// ── Math ───────────────────────────────────────────────────────────────────

/**
 * Clamp a numeric value between min and max.
 * @param {number} val
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

/**
 * Compute the mean of an array of numbers.
 * Returns null for empty or all-NaN arrays.
 */
export function mean(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return null;
  const valid = arr.map(Number).filter((v) => !isNaN(v));
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

// ── Entity helpers ─────────────────────────────────────────────────────────

/**
 * Safely get a numeric state value from the hass.states map.
 * @param {Object} haStates - hass.states
 * @param {string} entityId
 * @returns {number|null}
 */
export function entityValue(haStates, entityId) {
  if (!entityId || !haStates) return null;
  const entity = haStates[entityId];
  if (!entity) return null;
  const v = parseFloat(entity.state);
  return isNaN(v) ? null : v;
}

/**
 * Get an attribute value from an entity.
 */
export function entityAttr(haStates, entityId, attr) {
  if (!entityId || !haStates) return null;
  const entity = haStates[entityId];
  if (!entity || !entity.attributes) return null;
  return entity.attributes[attr] ?? null;
}

// ── Toasts ─────────────────────────────────────────────────────────────────

let _toastHost = null;

/**
 * Bind toast rendering to a DOM host (the panel shadow root).
 * @param {ParentNode} host
 */
export function initToast(host) {
  _toastHost = host;
}

/**
 * Show a transient toast notification inside the panel.
 * @param {string} message
 * @param {'success'|'error'} [type]
 */
export function showToast(message, type = 'success') {
  const parent = _toastHost ?? document.body;
  const toast = document.createElement('div');
  toast.className = `toast toast--${type === 'success' ? 'success' : 'error'}`;
  toast.textContent = message;
  parent.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}
