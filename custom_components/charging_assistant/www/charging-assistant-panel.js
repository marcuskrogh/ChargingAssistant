// charging-assistant-panel.js
// Custom element <ha-charging-assistant-panel> — shadow DOM entry point.
//
// Mirrors the HaIndustrialPanel pattern from HeatingAssistant exactly.
// Cache-bust token is read from this file's own ?v= query string so every
// dynamically-imported submodule gets the same version tag.
//
// HA loads custom panels as classic scripts in a shared global scope.  Visiting
// another custom panel re-runs this file; top-level const would throw
// "Identifier 'BASE_PATH' has already been declared".  Scope everything in an
// IIFE and skip when the element is already registered.
(() => {
  if (customElements.get('ha-charging-assistant-panel')) return;

  const BASE_PATH = '/ha-charging-assistant-panel';

const PANEL_VERSION = (() => {
  try {
    const src = document.currentScript?.src ?? '';
    const v = new URLSearchParams(src.split('?')[1] ?? '').get('v');
    if (v) return v;
  } catch (e) {
    /* fall through */
  }
  // Last-resort fallback; keep in sync with PANEL_VERSION in const.py.
  return '41';
})();

const IMPORT_MAP_ID = 'charging-assistant-importmap';

/**
 * Version-tag every relative submodule import.  Top-level page modules are
 * loaded with `?v=PANEL_VERSION`, but their static `import '../foo.js'`
 * dependencies resolve to bare URLs and can stay cached across releases —
 * which surfaces as "does not provide an export named …" after an update.
 *
 * The map lives in document.head and survives HA sidebar navigation (the panel
 * element is destroyed/recreated but the page is not reloaded).  Always refresh
 * it when the version tag changes so a stale map cannot pin submodules to an
 * older ?v= and leave the remounted panel blank until a manual refresh.
 */
function _ensureImportMap(version) {
  const head = document?.head;
  if (!head?.prepend || typeof document.getElementById !== 'function') return;
  const v = version || PANEL_VERSION;
  const existing = document.getElementById(IMPORT_MAP_ID);
  if (existing?.dataset?.version === v) return;
  existing?.remove();
  const tag = (path) => `${BASE_PATH}${path}?v=${v}`;
  const script = document.createElement('script');
  script.id = IMPORT_MAP_ID;
  script.type = 'importmap';
  script.dataset.version = v;
  script.textContent = JSON.stringify({
    scopes: {
      [`${BASE_PATH}/js/pages/`]: {
        '../chart-helpers.js': tag('/js/chart-helpers.js'),
        '../chart-primitives.js': tag('/js/chart-primitives.js'),
        '../plan-kpis.js': tag('/js/plan-kpis.js'),
        '../timeline-constraints.js': tag('/js/timeline-constraints.js'),
        '../unified-timeline.js': tag('/js/unified-timeline.js'),
        '../price-bar-chart.js': tag('/js/price-bar-chart.js'),
        '../ui-card.js': tag('/js/ui-card.js'),
        '../utils.js': tag('/js/utils.js'),
        '../kpi-engine.js': tag('/js/kpi-engine.js'),
        '../panel-hash.js': tag('/js/panel-hash.js'),
        '../ui-smart-charging.js': tag('/js/ui-smart-charging.js'),
        '../overview-schedule-today.js': tag('/js/overview-schedule-today.js'),
        '../overview-next-schedules.js': tag('/js/overview-next-schedules.js'),
        '../schedule-config-form.js': tag('/js/schedule-config-form.js'),
        '../schedule-expand.js': tag('/js/schedule-expand.js'),
        '../schedule-occurrence-edit.js': tag('/js/schedule-occurrence-edit.js'),
        '../scroll-preserve.js': tag('/js/scroll-preserve.js'),
        './overview.js': tag('/js/pages/overview.js'),
        './schedule.js': tag('/js/pages/schedule.js'),
      },
      [`${BASE_PATH}/js/`]: {
        './utils.js': tag('/js/utils.js'),
        './panel-hash.js': tag('/js/panel-hash.js'),
        './schedule-config-form.js': tag('/js/schedule-config-form.js'),
        './schedule-expand.js': tag('/js/schedule-expand.js'),
        './schedule-occurrence-edit.js': tag('/js/schedule-occurrence-edit.js'),
        './overview-next-schedules.js': tag('/js/overview-next-schedules.js'),
        './timeline-constraints.js': tag('/js/timeline-constraints.js'),
      },
    },
  });
  head.prepend(script);
}

// Poll interval: refresh panel state from the backend every 60 s.
const POLL_INTERVAL_MS = 60_000;

// hass can be reassigned many times per second (any entity in the whole HA
// instance changing triggers it while this panel is mounted); coalesce those
// bursts into a single state fetch instead of one per hass update.
const HASS_FETCH_DEBOUNCE_MS = 1500;

// If a boot stalls (a hung dynamic import leaves the panel on "INITIALIZING…"
// with no router), the watchdog abandons the stalled attempt and retries so the
// panel can never get permanently stuck requiring a manual page reload.  Generous
// enough that a slow first-ever asset fetch is not interrupted.
const BOOT_WATCHDOG_MS = 6000;

class HaChargingAssistantPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._hass = null;
    this._conn = null;       // HAConnection instance
    this._router = null;     // Router instance
    this._state = {};        // latest coordinator state dict
    this._stateLoaded = false;
    this._stateSnapshot = ''; // JSON of last state rendered into the active page
    this._stateRetryTimer = null;
    this._booting = false;
    this._bootGeneration = 0;
    this._renderGeneration = 0;
    // Recovery timer that re-boots if an attempt stalls before a router exists.
    this._watchdogTimer = null;
    this._pollTimer = null;
    this._hassFetchDebounceTimer = null;
    this._navOpen = false;
    // Stable reference so the same listener can be added/removed across
    // disconnect/reconnect cycles without accumulating duplicates.
    this._onHashChange = () => this._updateActiveNav();
    // Paint immediately so sidebar navigation never shows a blank white host
    // while HA is wiring properties or dynamic imports are in flight.
    this._renderBootPlaceholder();
  }

  _panelState() {
    return { ...this._state, panel_loaded: this._stateLoaded };
  }

  // ── HA lifecycle ────────────────────────────────────────────────────────

  _resetStaleBoot() {
    // Sidebar remount can reconnect before a stalled boot clears _booting,
    // leaving the panel stuck until a full page reload.
    if (this._booting && !this._router && this.isConnected) {
      this._bootGeneration++;
      this._booting = false;
      this._clearBootWatchdog();
    }
  }

  _ensureBooted() {
    this._resetStaleBoot();
    if (this._hass && this.isConnected && !this._router && !this._booting) {
      this._boot();
    }
  }

  set hass(hass) {
    this._hass = hass;
    if (this._conn) {
      this._conn.updateHass(hass);
    }
    if (this._menuButton) {
      this._menuButton.hass = hass;
    }
    if (this._router) {
      // hass is reassigned on essentially every entity state change across the
      // whole HA instance while this panel is mounted, not just when our own
      // entities change — fetching on every single one caused a visible
      // "jitter" as pages re-rendered many times per second. Debounce so a
      // burst of unrelated hass updates collapses into one state fetch.
      this._scheduleFetchStateDebounced();
    } else {
      this._ensureBooted();
    }
  }

  _scheduleFetchStateDebounced() {
    if (this._hassFetchDebounceTimer) return;
    this._hassFetchDebounceTimer = setTimeout(() => {
      this._hassFetchDebounceTimer = null;
      this._fetchState();
    }, HASS_FETCH_DEBOUNCE_MS);
  }

  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menuButton) {
      this._menuButton.narrow = narrow;
    }
  }

  set panel(panel) {
    this._panel = panel;
  }

  // HA may batch property updates on reconnect instead of calling setters
  // individually — support that path so hass/narrow/panel still refresh.
  setProperties(props) {
    if ('hass' in props) this.hass = props.hass;
    if ('narrow' in props) this.narrow = props.narrow;
    if ('panel' in props) this.panel = props.panel;
    // HA normally calls setProperties before appendChild, but some frontend
    // paths deliver a batched update after connect — cover both orderings.
    this._ensureBooted();
  }

  _startBootWatchdog(generation) {
    this._clearBootWatchdog();
    this._watchdogTimer = setTimeout(() => {
      this._watchdogTimer = null;
      // Only intervene if THIS boot attempt is still the current one, we are
      // still connected, and it never produced a router (i.e. it stalled).
      if (this.isConnected && !this._router && generation === this._bootGeneration) {
        // Invalidate the stalled attempt so its eventual (or never) resolution
        // cannot race the retry, release the guard, and boot again from scratch.
        this._bootGeneration++;
        this._booting = false;
        this._boot();
      }
    }, BOOT_WATCHDOG_MS);
  }

  _clearBootWatchdog() {
    if (this._watchdogTimer) {
      clearTimeout(this._watchdogTimer);
      this._watchdogTimer = null;
    }
  }

  connectedCallback() {
    // HA sets panel properties before appendChild and may not call set hass
    // again when the hass object reference is unchanged — boot here instead.
    this._ensureBooted();
  }

  disconnectedCallback() {
    // Discard any in-flight async boot work started before disconnect.
    this._bootGeneration++;
    this._booting = false;
    this._clearBootWatchdog();
    this._stopPoll();
    this._clearStateRetry();
    if (this._hassFetchDebounceTimer) {
      clearTimeout(this._hassFetchDebounceTimer);
      this._hassFetchDebounceTimer = null;
    }
    if (this._router) {
      this._router.stop();
      this._router = null;
    }
    this._conn = null;
    this._menuButton = null;
    this._pageFactories = null;
    if (this._currentPage?.destroy) {
      this._currentPage.destroy();
    }
    this._currentPage = null;
    window.removeEventListener('hashchange', this._onHashChange);
    if (this._stripLeakedPanelHash) {
      this._stripLeakedPanelHash();
    }
  }

  // ── Boot ────────────────────────────────────────────────────────────────

  async _boot() {
    if (!this.isConnected || !this._hass) {
      return;
    }

    const generation = ++this._bootGeneration;
    this._booting = true;
    this._startBootWatchdog(generation);
    _ensureImportMap(PANEL_VERSION);

    try {
      const [
        { setPanelHash, installPanelHashGuard, stripLeakedPanelHash, isPanelHash },
        { initToast },
      ] = await Promise.all([
        import(`${BASE_PATH}/js/panel-hash.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/utils.js?v=${PANEL_VERSION}`),
      ]);

      if (generation !== this._bootGeneration || !this.isConnected) {
        return;
      }

      this._setPanelHash = setPanelHash;
      this._isPanelHash = isPanelHash;
      this._stripLeakedPanelHash = stripLeakedPanelHash;
      installPanelHashGuard();
      this._renderShell();
      initToast(this.shadowRoot);

      const [
        { HAConnection },
        { Router },
        { renderOverview },
        { renderSchedule },
        { renderPriceForecast },
        { renderTuning },
        { renderConfiguration },
        { renderStatistics },
      ] = await Promise.all([
        import(`${BASE_PATH}/js/ha-connection.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/router.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/overview.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/schedule.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/price-forecast.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/tuning.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/configuration.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/statistics.js?v=${PANEL_VERSION}`),
      ]);

      if (generation !== this._bootGeneration || !this.isConnected) {
        return;
      }

      this._conn = new HAConnection(this._hass);

      const contentEl = this.shadowRoot.getElementById('content');

      // Build a simple hash-router with page factories.
      this._router = new Router({
        overview: '#overview',
        schedule: '#schedule',
        'price-forecast': '#price-forecast',
        statistics: '#statistics',
        tuning: '#tuning',
        configuration: '#configuration',
      });

      const pageFactories = {
        overview: (container) => renderOverview(container, this._panelState(), this._conn),
        schedule: (container) => {
          const subRoute = this._router.getSubRoute() || '';
          const editMatch = subRoute.match(/^edit\/([^/]+)(?:\/(\d{4}-\d{2}-\d{2}))?$/);
          const editScheduleId = editMatch ? editMatch[1] : null;
          const editOccurrenceDate = editMatch?.[2] || null;
          return renderSchedule(container, this._panelState(), this._conn, {
            editScheduleId,
            editOccurrenceDate,
          });
        },
        'price-forecast': (container) => renderPriceForecast(container, this._panelState(), this._conn),
        statistics: (container) => renderStatistics(container, this._panelState(), this._conn),
        tuning: (container) => renderTuning(container, this._panelState(), this._conn),
        // hass is passed for the searchable entity pickers; the sub-route slug
        // selects the configuration sub-page (#configuration/<area>).
        configuration: (container) => renderConfiguration(
          container, this._panelState(), this._conn, this._hass, this._router.getSubRoute(),
        ),
      };

      this._pageFactories = pageFactories;
      this._currentPage = null;

      this._router.onNavigate((pageKey) => {
        this._renderPage(pageKey);
        this._updateActiveNav();
      });

      // Render the page immediately from whatever state we have so first paint
      // never blocks on a WebSocket round-trip.  A working router means boot
      // succeeded — stand the watchdog down.
      this._router.start();
      this._clearBootWatchdog();
      this._updateActiveNav();
      this._updateHeader();
      this._startPoll();

      // Fetch the initial coordinator state in the background and update the
      // already-rendered page when it arrives; a slow/hung WS can no longer
      // freeze the UI on "INITIALIZING…".
      this._fetchState();
    } catch (err) {
      if (generation !== this._bootGeneration) {
        return;
      }
      const contentEl = this.shadowRoot.getElementById('content');
      if (contentEl) {
        contentEl.innerHTML = `
          <div class="loading text-red">
            LOAD ERROR — ${err?.message || err}<br>
            <small style="opacity:0.6;">Check the browser console for details.</small>
          </div>`;
      }
      console.error('[charging-assistant] Boot failed:', err);
    } finally {
      if (generation === this._bootGeneration) {
        this._booting = false;
      }
    }
  }

  // ── Page rendering ───────────────────────────────────────────────────────

  _createGuardedContainer(contentEl, renderId) {
    const panel = this;
    const isStale = () => renderId !== panel._renderGeneration;
    return new Proxy(contentEl, {
      get(target, prop) {
        const val = target[prop];
        if (typeof val === 'function') {
          return (...args) => {
            if (isStale()) return undefined;
            return val.apply(target, args);
          };
        }
        return val;
      },
      set(target, prop, value) {
        if (isStale()) return true;
        target[prop] = value;
        return true;
      },
    });
  }

  async _renderPage(pageKey) {
    const renderId = ++this._renderGeneration;

    // Destroy previous page if it has a destroy hook.
    if (this._currentPage && this._currentPage.destroy) {
      this._currentPage.destroy();
    }
    this._currentPage = null;

    const contentEl = this.shadowRoot.getElementById('content');
    if (!contentEl || !this._pageFactories) return;

    const factory = this._pageFactories[pageKey] || this._pageFactories['overview'];
    if (!factory) return;

    const guarded = this._createGuardedContainer(contentEl, renderId);

    try {
      const result = factory(guarded);
      const pageObj = result && typeof result.then === 'function' ? await result : result;
      if (renderId !== this._renderGeneration) return;
      this._currentPage = pageObj || null;
      this._stateSnapshot = this._stateKey(this._state);
    } catch (err) {
      if (renderId !== this._renderGeneration) return;
      contentEl.innerHTML = `
        <div class="loading text-red">
          PAGE ERROR — ${err?.message || err}<br>
          <small style="opacity:0.6;">Check the browser console for details.</small>
        </div>`;
      console.error('[charging-assistant] Page render failed:', err);
    }
  }

  // ── Polling ──────────────────────────────────────────────────────────────

  _startPoll() {
    this._stopPoll();
    this._pollTimer = setInterval(() => this._fetchState(), POLL_INTERVAL_MS);
  }

  _stopPoll() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  _clearStateRetry() {
    if (this._stateRetryTimer) {
      clearTimeout(this._stateRetryTimer);
      this._stateRetryTimer = null;
    }
  }

  _stateKey(state) {
    try {
      const copy = { ...(state ?? {}) };
      // The backend appends a synthetic NOW history point with a fresh timestamp
      // on every get_panel_state call; ignore it when detecting meaningful changes.
      if (Array.isArray(copy.history) && copy.history.length > 0) {
        copy.history = copy.history.map((point, index, arr) => (
          index === arr.length - 1 ? { ...point, t: '' } : point
        ));
      }
      return JSON.stringify(copy);
    } catch {
      return '';
    }
  }

  _isMeaningfulState(state) {
    return state != null && typeof state === 'object' && Object.keys(state).length > 0;
  }

  _scheduleStateRetry() {
    if (this._stateRetryTimer || this._stateLoaded) return;
    this._stateRetryTimer = setTimeout(() => {
      this._stateRetryTimer = null;
      if (!this._stateLoaded && this._conn) {
        this._fetchState();
      }
    }, 500);
  }

  async _fetchState() {
    if (!this._conn) return;
    try {
      const state = await this._conn.getState();
      if (!this._isMeaningfulState(state)) {
        if (!this._stateLoaded) {
          this._scheduleStateRetry();
        }
        return;
      }
      this._state = state;
      this._stateLoaded = true;
      this._clearStateRetry();
      this._onStateUpdate();
    } catch (e) {
      console.warn('[charging-assistant] State fetch failed:', e);
      if (!this._stateLoaded) {
        this._scheduleStateRetry();
      }
    }
  }

  _onStateUpdate() {
    const snapshot = this._stateKey(this._state);
    const stateChanged = snapshot !== this._stateSnapshot;

    // Propagate new state to the currently-rendered page.
    if (this._currentPage && typeof this._currentPage.update === 'function') {
      if (stateChanged) {
        this._currentPage.update(this._panelState());
        this._stateSnapshot = snapshot;
      }
    } else if (this._router && stateChanged) {
      // Page modules render once at navigation time; when coordinator state
      // arrives after boot (or changes later) re-render the active page so KPIs
      // and health indicators reflect live HA data instead of the empty {} used
      // for the non-blocking first paint.
      const pageKey = this._router.currentPage || 'overview';
      this._renderPage(pageKey);
    }
    this._updateHeader();
  }

  // ── Shell ────────────────────────────────────────────────────────────────

  _renderBootPlaceholder() {
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          min-height: 100%;
          background: #1a1d23;
          color: #9aa0a8;
          font-family: 'Roboto', 'Noto', sans-serif;
        }
      </style>
      <div class="loading" style="padding:24px;font-size:13px;letter-spacing:0.06em;">
        INITIALIZING...
      </div>
    `;
  }

  _renderShell() {
    this.shadowRoot.innerHTML = `
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700&display=swap">
      <link rel="stylesheet" href="${BASE_PATH}/css/industrial.css?v=${PANEL_VERSION}">
      <div class="shell">
        <div id="top-bar"></div>
        <nav class="panel-nav" id="panel-nav">
          <div class="panel-nav__brand">
            <svg class="panel-nav__logo" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
              <!-- Home Assistant house outline (deeper teal structure) -->
              <path d="M3.2 11.3 L12 4 L20.8 11.3 V19.0 a1.5 1.5 0 0 1 -1.5 1.5 H4.7 a1.5 1.5 0 0 1 -1.5 -1.5 Z"
                    fill="none" stroke="#0a8f78" stroke-width="2"
                    stroke-linejoin="round" stroke-linecap="round"/>
              <!-- EV-charging lightning bolt (bright teal accent) -->
              <path d="M13.4 8.2 L8.7 14.6 H11.5 L10.7 18.8 L15.9 11.9 H12.8 Z"
                    fill="#00d4aa"/>
            </svg>
            <span class="panel-nav__name" id="app-name">CHARGING ASSISTANT</span>
          </div>
          <div class="panel-nav__links" id="nav-links">
            <a class="panel-nav__link" href="#overview">OVERVIEW</a>
            <a class="panel-nav__link" href="#schedule">SCHEDULE</a>
            <a class="panel-nav__link" href="#price-forecast">PRICE FORECAST</a>
            <a class="panel-nav__link" href="#statistics">STATISTICS</a>
            <a class="panel-nav__link" href="#tuning">TUNING</a>
            <a class="panel-nav__link" href="#configuration">CONFIGURATION</a>
          </div>
          <span class="panel-nav__fill"></span>
          <div class="panel-nav__controls">
            <div class="panel-nav__live-indicator panel-nav__health--connecting" id="conn-indicator">
              <span class="live-dot live-dot--connecting" id="conn-dot"></span>
              <span class="live-label live-label--connecting" id="conn-label">CONNECTING</span>
            </div>
          </div>
          <button class="panel-nav__toggle" id="nav-toggle"
                  aria-label="Toggle navigation" aria-expanded="false">
            <span class="panel-nav__toggle-icon">&#9776;</span>
            <span class="panel-nav__toggle-label">PAGES</span>
          </button>
        </nav>
        <main id="content" class="content">
          <div class="loading">INITIALIZING...</div>
        </main>
      </div>
    `;

    this._buildTopBar();
    this._wireNavToggle();
    this._wireNavLinks();
    this._wireContentLinks();

    // Watch for hash changes to update nav highlight.
    window.addEventListener('hashchange', this._onHashChange);
  }

  _buildTopBar() {
    const container = this.shadowRoot.getElementById('top-bar');
    const toolbar = document.createElement('app-toolbar');
    const menuBtn = document.createElement('ha-menu-button');
    menuBtn.hass = this._hass;
    menuBtn.narrow = this._narrow ?? window.innerWidth < 870;
    this._menuButton = menuBtn;
    toolbar.appendChild(menuBtn);
    container.appendChild(toolbar);
  }

  _wireNavToggle() {
    const toggle = this.shadowRoot.getElementById('nav-toggle');
    const links = this.shadowRoot.getElementById('nav-links');
    if (!toggle || !links) return;
    toggle.addEventListener('click', () => {
      const open = links.classList.toggle('panel-nav__links--open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  _wireNavLinks() {
    const links = this.shadowRoot.getElementById('nav-links');
    this.shadowRoot.querySelectorAll('.panel-nav__link').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const setHash = this._setPanelHash || ((h) => { window.location.hash = h; });
        setHash(link.getAttribute('href'));
        // Close mobile dropdown.
        if (links) {
          links.classList.remove('panel-nav__links--open');
          const toggle = this.shadowRoot.getElementById('nav-toggle');
          if (toggle) toggle.setAttribute('aria-expanded', 'false');
        }
      });
    });
  }

  _wireContentLinks() {
    // In-content links like "View full price forecast" (#price-forecast) or
    // schedule Edit links (#schedule/edit/<id>) are plain anchors; HA's global
    // click handler intercepts them before the browser applies the hash, so
    // they silently do nothing. Route them the same way the nav links are
    // routed: preventDefault + explicit panel-hash write.
    const content = this.shadowRoot.getElementById('content');
    if (!content) return;
    content.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = e.target?.closest?.('a[href^="#"]');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href === '#') return;
      if (this._isPanelHash && !this._isPanelHash(href)) return;
      e.preventDefault();
      const setHash = this._setPanelHash || ((h) => { window.location.hash = h; });
      setHash(href);
    });
  }

  _updateActiveNav() {
    const hash = window.location.hash.slice(1) || 'overview';
    const segment = hash.split('/')[0];
    this.shadowRoot.querySelectorAll('.panel-nav__link').forEach((link) => {
      const route = link.getAttribute('href').slice(1);
      link.classList.toggle('panel-nav__link--active', route === segment);
    });
  }

  _resolveHealthStatus() {
    if (!this._stateLoaded) {
      return 'connecting';
    }

    const state = this._state;
    const pluggedIn = Boolean(state.plugged_in ?? state.car_connected);
    const systemEnabled = Boolean(state.system_enabled);
    const hasPriceEntity = Boolean(state.has_price_entity);
    const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
    const priceNow = state.price_now;
    const noPriceData = !hasPriceEntity
      || (systemEnabled && priceForecast.length === 0 && priceNow == null);

    if (noPriceData) return 'no-price-data';
    if (state.car_online === false || state.car_reachable === false) return 'car-offline';
    if (!pluggedIn) return 'not-plugged-in';
    return 'ok';
  }

  _updateHeader() {
    const status = this._resolveHealthStatus();
    const config = {
      connecting: {
        label: 'CONNECTING',
        dotClass: 'live-dot--connecting',
        labelClass: 'live-label--connecting',
        healthClass: 'panel-nav__health--connecting',
      },
      'no-price-data': {
        label: 'NO PRICE DATA',
        dotClass: 'live-dot--warning',
        labelClass: 'live-label--warning',
        healthClass: 'panel-nav__health--warning',
      },
      'car-offline': {
        label: 'CAR OFFLINE',
        dotClass: 'live-dot--error',
        labelClass: 'live-label--error',
        healthClass: 'panel-nav__health--error',
      },
      'not-plugged-in': {
        label: 'NOT PLUGGED IN',
        dotClass: 'live-dot--warning',
        labelClass: 'live-label--warning',
        healthClass: 'panel-nav__health--warning',
      },
      ok: {
        label: 'ALL SYSTEMS OK',
        dotClass: 'live-dot--ok',
        labelClass: 'live-label--ok',
        healthClass: 'panel-nav__health--ok',
      },
    }[status];

    // Live-bar: the whole nav strip signals run state. Driven by the system
    // being actively engaged (Charging's analogue of Heating's system_enabled).
    // Until state has loaded, treat the bar as stopped/not-live. The health
    // strip above is complementary and remains independent of this.
    const isLive = this._stateLoaded && Boolean(this._state.system_enabled);
    const nav = this.shadowRoot.getElementById('panel-nav');
    if (nav) {
      nav.classList.toggle('panel-nav--live', isLive);
      nav.classList.toggle('panel-nav--stopped', !isLive);
    }

    const indicator = this.shadowRoot.getElementById('conn-indicator');
    const dot = this.shadowRoot.getElementById('conn-dot');
    const label = this.shadowRoot.getElementById('conn-label');

    if (indicator) {
      indicator.className = `panel-nav__live-indicator ${config.healthClass}`;
    }
    if (dot) {
      dot.className = `live-dot ${config.dotClass}`;
    }
    if (label) {
      label.textContent = config.label;
      label.className = `live-label ${config.labelClass}`;
    }
  }
}

  customElements.define('ha-charging-assistant-panel', HaChargingAssistantPanel);
})();
