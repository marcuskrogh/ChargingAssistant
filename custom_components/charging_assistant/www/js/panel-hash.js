/**
 * panel-hash.js
 * Coordinates panel SPA hashes with Home Assistant's global location.hash.
 *
 * HA pages such as /config/integrations use hash fragments for their own deep
 * links (e.g. #domain=…).  The Charging Assistant panel must only read/write
 * its own hashes while the user is on /ha-charging-assistant, and must strip
 * any panel hash that leaks onto other HA routes.
 */

/** Must match PANEL_URL_PATH in const.py. */
export const PANEL_ROUTE = '/ha-charging-assistant';

/** First path segment of every panel route hash. */
export const PANEL_HASH_SEGMENTS = new Set([
  'overview',
  'schedule',
  'price-forecast',
  'statistics',
  'tuning',
  'configuration',
]);

let _guardInstalled = false;

/** @returns {boolean} True when the browser is on the panel page. */
export function isOnPanelRoute() {
  const path = window.location?.pathname ?? '';
  return path === PANEL_ROUTE || path.startsWith(`${PANEL_ROUTE}/`);
}

/**
 * @param {string} hash - Raw hash with or without leading '#'.
 * @returns {boolean} True when the hash belongs to this panel's router.
 */
export function isPanelHash(hash) {
  const segment = String(hash || '').replace(/^#/, '').split('/')[0];
  return PANEL_HASH_SEGMENTS.has(segment);
}

/**
 * Write a panel hash only while on the panel route.
 * @param {string} hash
 */
export function setPanelHash(hash) {
  if (!isOnPanelRoute()) return;
  const normalized = hash.startsWith('#') ? hash : `#${hash}`;
  if (window.location.hash !== normalized) {
    window.location.hash = normalized;
  }
}

/**
 * Remove a panel hash that leaked onto a non-panel HA route.
 * Uses replaceState so HA's own hash routing is not disturbed.
 */
export function stripLeakedPanelHash() {
  if (isOnPanelRoute()) return;
  if (!isPanelHash(window.location.hash)) return;
  const url = `${window.location.pathname}${window.location.search}`;
  history.replaceState(history.state, '', url);
}

/**
 * Install a document-level guard that strips leaked panel hashes whenever
 * the user navigates away from the panel route.  Safe to call repeatedly.
 */
export function installPanelHashGuard() {
  if (_guardInstalled) return;
  _guardInstalled = true;
  const check = () => stripLeakedPanelHash();
  window.addEventListener('hashchange', check);
  window.addEventListener('popstate', check);
  check();
}
