/**
 * router.js
 * Simple hash-based SPA router for the Charging Assistant panel.
 *
 * Usage:
 *   const router = new Router({ 'overview': '#overview', 'schedule': '#schedule', ... });
 *   router.onNavigate((pageKey) => renderPage(pageKey));
 *   router.start();
 *   // ...
 *   router.navigate('schedule');
 *   router.navigate('schedule', 'edit/' + scheduleId);
 *   router.stop();
 */

import { isOnPanelRoute, setPanelHash } from './panel-hash.js';

export class Router {
  /**
   * @param {Object.<string, string>} routes
   *   Mapping of page key → hash string, e.g. { overview: '#overview', ... }
   */
  constructor(routes) {
    this._routes = routes;           // { pageKey: '#hash' }
    this._hashToKey = {};            // reverse map: '#hash' → pageKey
    this._callbacks = [];            // onNavigate subscribers
    this._currentPage = null;
    this._currentSubRoute = '';
    this._bound = this._onHashChange.bind(this);

    // Build reverse map.
    for (const [key, hash] of Object.entries(routes)) {
      this._hashToKey[hash] = key;
      // Also map without the '#' prefix for convenience.
      this._hashToKey[hash.replace(/^#/, '')] = key;
    }
  }

  // ── Public API ─────────────────────────────────────────────────────────

  /** Start listening to hash changes and resolve the current route. */
  start() {
    window.addEventListener('hashchange', this._bound);
    this._navigate();
  }

  /** Stop listening to hash changes. */
  stop() {
    window.removeEventListener('hashchange', this._bound);
  }

  /**
   * Programmatically navigate to a page.
   * @param {string} pageKeyOrHash - page key (e.g. 'schedule') or legacy hash ('#schedule')
   * @param {string} [subPath] - optional sub-route appended after the page hash
   */
  navigate(pageKeyOrHash, subPath) {
    if (!isOnPanelRoute()) return;

    let hash;
    if (subPath !== undefined) {
      const baseHash = this._routes[pageKeyOrHash] || `#${pageKeyOrHash}`;
      const prefix = baseHash.replace(/^#/, '');
      const cleanSub = String(subPath).replace(/^\//, '');
      hash = cleanSub ? `#${prefix}/${cleanSub}` : baseHash;
    } else if (this._routes[pageKeyOrHash]) {
      hash = this._routes[pageKeyOrHash];
    } else {
      hash = pageKeyOrHash.startsWith('#') ? pageKeyOrHash : `#${pageKeyOrHash}`;
    }
    setPanelHash(hash);
    // hashchange will fire and call _navigate; nothing more needed here.
  }

  /**
   * Register a callback to be invoked whenever the route changes.
   * @param {function(pageKey: string): void} callback
   */
  onNavigate(callback) {
    this._callbacks.push(callback);
  }

  /** @returns {string|null} Current page key, or null if not yet resolved. */
  get currentPage() {
    return this._currentPage;
  }

  /**
   * Sub-route segment after the page hash, e.g. 'edit/abc-uuid' for
   * '#schedule/edit/abc-uuid'. Empty string when none.
   * @returns {string}
   */
  getSubRoute() {
    return this._currentSubRoute;
  }

  // ── Internal ───────────────────────────────────────────────────────────

  _onHashChange() {
    this._navigate();
  }

  _navigate() {
    if (!isOnPanelRoute()) return;

    const rawHash = window.location.hash || '';
    const parts = rawHash.replace(/^#/, '').split('/');
    const segment = parts[0] || '';
    const subRoute = parts.slice(1).join('/');

    // Look up by '#segment' then by bare 'segment', fallback to first route.
    const pageKey =
      this._hashToKey['#' + segment] ||
      this._hashToKey[segment] ||
      this._getDefaultKey();

    if (pageKey === this._currentPage && subRoute === this._currentSubRoute) return;
    this._currentPage = pageKey;
    this._currentSubRoute = subRoute;

    for (const cb of this._callbacks) {
      try {
        cb(pageKey);
      } catch (e) {
        console.error('[Router] onNavigate callback threw:', e);
      }
    }
  }

  _getDefaultKey() {
    // Return the first key in the routes object.
    return Object.keys(this._routes)[0] || null;
  }
}
