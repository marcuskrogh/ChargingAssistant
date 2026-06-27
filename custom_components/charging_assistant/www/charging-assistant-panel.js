// charging-assistant-panel.js
// Custom element <ha-charging-assistant-panel> — shadow DOM entry point.
//
// Mirrors the HaIndustrialPanel pattern from HeatingAssistant exactly.
// Cache-bust token is read from this file's own ?v= query string so every
// dynamically-imported submodule gets the same version tag.

const BASE_PATH = '/ha-charging-assistant-panel';

const PANEL_VERSION = (() => {
  try {
    const src = document.currentScript?.src ?? '';
    const v = new URLSearchParams(src.split('?')[1] ?? '').get('v');
    if (v) return v;
  } catch (e) {
    /* fall through */
  }
  return '1';
})();

// Poll interval: refresh panel state from the backend every 60 s.
const POLL_INTERVAL_MS = 60_000;

class HaChargingAssistantPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._hass = null;
    this._conn = null;       // HAConnection instance
    this._router = null;     // Router instance
    this._state = {};        // latest coordinator state dict
    this._initialized = false;
    this._pollTimer = null;
    this._navOpen = false;
  }

  // ── HA lifecycle ────────────────────────────────────────────────────────

  set hass(hass) {
    this._hass = hass;
    if (this._conn) {
      this._conn.updateHass(hass);
    }
    if (this._menuButton) {
      this._menuButton.hass = hass;
    }
    if (!this._initialized && hass) {
      this._initialized = true;
      this._boot();
    } else if (this._initialized) {
      // Refresh state on every hass update (entities may have changed).
      this._fetchState();
    }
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

  connectedCallback() {
    // Resume polling when element is reconnected to DOM.
    if (this._initialized) {
      this._startPoll();
    }
  }

  disconnectedCallback() {
    this._stopPoll();
    if (this._router) {
      this._router.stop();
    }
  }

  // ── Boot ────────────────────────────────────────────────────────────────

  async _boot() {
    this._renderShell();

    try {
      const [
        { HAConnection },
        { Router },
        { renderOverview },
        { renderSchedule },
        { renderPriceForecast },
        { renderTuning },
        { renderConfiguration },
      ] = await Promise.all([
        import(`${BASE_PATH}/js/ha-connection.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/router.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/overview.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/schedule.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/price-forecast.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/tuning.js?v=${PANEL_VERSION}`),
        import(`${BASE_PATH}/js/pages/configuration.js?v=${PANEL_VERSION}`),
      ]);

      this._conn = new HAConnection(this._hass);

      // Fetch initial coordinator state.
      this._state = await this._conn.getState().catch(() => ({}));

      const contentEl = this.shadowRoot.getElementById('content');

      // Build a simple hash-router with page factories.
      this._router = new Router({
        overview: '#overview',
        schedule: '#schedule',
        'price-forecast': '#price-forecast',
        tuning: '#tuning',
        configuration: '#configuration',
      });

      const pageFactories = {
        overview: () => renderOverview(contentEl, this._state, this._conn),
        schedule: () => renderSchedule(contentEl, this._state, this._conn),
        'price-forecast': () => renderPriceForecast(contentEl, this._state, this._conn),
        tuning: () => renderTuning(contentEl, this._state, this._conn),
        configuration: () => renderConfiguration(contentEl, this._state, this._conn),
      };

      this._pageFactories = pageFactories;
      this._currentPage = null;

      this._router.onNavigate((pageKey) => {
        this._renderPage(pageKey);
        this._updateActiveNav();
      });

      this._router.start();
      this._updateActiveNav();
      this._startPoll();
    } catch (err) {
      const contentEl = this.shadowRoot.getElementById('content');
      if (contentEl) {
        contentEl.innerHTML = `
          <div class="loading" style="color:#f44336;">
            LOAD ERROR — ${err?.message || err}<br>
            <small style="opacity:0.6;">Check the browser console for details.</small>
          </div>`;
      }
      console.error('[charging-assistant] Boot failed:', err);
    }
  }

  // ── Page rendering ───────────────────────────────────────────────────────

  _renderPage(pageKey) {
    // Destroy previous page if it has a destroy hook.
    if (this._currentPage && this._currentPage.destroy) {
      this._currentPage.destroy();
    }
    this._currentPage = null;

    const contentEl = this.shadowRoot.getElementById('content');
    if (!contentEl || !this._pageFactories) return;

    const factory = this._pageFactories[pageKey] || this._pageFactories['overview'];
    if (factory) {
      this._currentPage = factory() || null;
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

  async _fetchState() {
    if (!this._conn) return;
    try {
      const state = await this._conn.getState();
      this._state = state;
      this._onStateUpdate();
    } catch (e) {
      console.warn('[charging-assistant] State fetch failed:', e);
    }
  }

  _onStateUpdate() {
    // Propagate new state to the currently-rendered page if it supports update.
    if (this._currentPage && this._currentPage.update) {
      this._currentPage.update(this._state);
    }
    this._updateHeader();
  }

  // ── Shell ────────────────────────────────────────────────────────────────

  _renderShell() {
    this.shadowRoot.innerHTML = `
      <link rel="stylesheet" href="${BASE_PATH}/css/industrial.css?v=${PANEL_VERSION}">
      <div class="shell">
        <div id="top-bar"></div>
        <nav class="panel-nav" id="panel-nav">
          <div class="panel-nav__brand">
            <svg class="panel-nav__logo" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
              <!-- Car body -->
              <path d="M 10 60 L 10 75 L 90 75 L 90 60 L 75 40 L 25 40 Z"
                    fill="none" stroke="#00d4aa" stroke-width="4"
                    stroke-linejoin="round" stroke-linecap="round"/>
              <!-- Windscreen -->
              <path d="M 27 40 L 35 55 L 65 55 L 73 40 Z"
                    fill="none" stroke="#00d4aa" stroke-width="3"
                    stroke-linejoin="round"/>
              <!-- Left wheel -->
              <circle cx="27" cy="75" r="9" fill="none" stroke="#00d4aa" stroke-width="4"/>
              <!-- Right wheel -->
              <circle cx="73" cy="75" r="9" fill="none" stroke="#00d4aa" stroke-width="4"/>
              <!-- Lightning bolt -->
              <path d="M 52 27 L 44 45 L 50 45 L 48 60 L 58 38 L 52 38 Z"
                    fill="#00d4aa"/>
            </svg>
            <span class="panel-nav__name" id="ev-name">CHARGING ASSISTANT</span>
          </div>
          <div class="panel-nav__links" id="nav-links">
            <a class="panel-nav__link" href="#overview">OVERVIEW</a>
            <a class="panel-nav__link" href="#schedule">SCHEDULE</a>
            <a class="panel-nav__link" href="#price-forecast">PRICE FORECAST</a>
            <a class="panel-nav__link" href="#tuning">TUNING</a>
            <a class="panel-nav__link" href="#configuration">CONFIGURATION</a>
          </div>
          <span class="panel-nav__fill"></span>
          <div class="panel-nav__controls">
            <div class="panel-nav__live-indicator" id="conn-indicator">
              <span class="live-dot live-dot--stopped" id="conn-dot"></span>
              <span class="live-label live-label--stopped" id="conn-label">CONNECTING</span>
            </div>
            <div class="panel-nav__status-badge" id="reachability-badge" hidden></div>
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

    // Watch for hash changes to update nav highlight.
    window.addEventListener('hashchange', () => this._updateActiveNav());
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
        window.location.hash = link.getAttribute('href');
        // Close mobile dropdown.
        if (links) {
          links.classList.remove('panel-nav__links--open');
          const toggle = this.shadowRoot.getElementById('nav-toggle');
          if (toggle) toggle.setAttribute('aria-expanded', 'false');
        }
      });
    });
  }

  _updateActiveNav() {
    const hash = window.location.hash.slice(1) || 'overview';
    this.shadowRoot.querySelectorAll('.panel-nav__link').forEach((link) => {
      const route = link.getAttribute('href').slice(1);
      link.classList.toggle('panel-nav__link--active', route === hash);
    });
  }

  _updateHeader() {
    // Update EV name label.
    const nameEl = this.shadowRoot.getElementById('ev-name');
    if (nameEl && this._state.ev_name) {
      nameEl.textContent = this._state.ev_name.toUpperCase();
    }
    // Update plug status indicator.
    const dot = this.shadowRoot.getElementById('conn-dot');
    const label = this.shadowRoot.getElementById('conn-label');
    const pluggedIn = Boolean(this._state.plugged_in ?? this._state.car_connected);
    if (dot) {
      dot.className = pluggedIn
        ? 'live-dot live-dot--live'
        : 'live-dot live-dot--amber';
    }
    if (label) {
      label.textContent = pluggedIn ? 'PLUGGED IN' : 'NOT PLUGGED IN';
      label.className = pluggedIn
        ? 'live-label live-label--live'
        : 'live-label live-label--amber';
    }
    // Secondary car reachability badge (informational only).
    const reachBadge = this.shadowRoot.getElementById('reachability-badge');
    if (reachBadge) {
      const carReachable = this._state.car_reachable;
      if (carReachable === false) {
        reachBadge.hidden = false;
        reachBadge.className = 'panel-nav__status-badge panel-nav__status-badge--offline';
        reachBadge.textContent = 'CAR OFFLINE';
      } else if (carReachable === true && this._state.has_soc_sensor) {
        reachBadge.hidden = false;
        reachBadge.className = 'panel-nav__status-badge panel-nav__status-badge--live';
        reachBadge.textContent = 'DATA LIVE';
      } else {
        reachBadge.hidden = true;
        reachBadge.textContent = '';
      }
    }
  }
}

customElements.define('ha-charging-assistant-panel', HaChargingAssistantPanel);
