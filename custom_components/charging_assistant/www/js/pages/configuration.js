// Configuration page — central place to configure everything about the
// Charging Assistant from inside the industrial UI, instead of the native
// Home Assistant config flow.  Mirrors the Heating Assistant configuration
// design: a landing page of cards, one sub-page per configuration area,
// section cards with described parameter fields, searchable entity pickers
// and an actions bar with inline status feedback.
//
// Sub-pages are reached via the hash:
//
//   #configuration            → landing (cards)
//   #configuration/vehicle    → vehicle & charger parameters
//   #configuration/sensors    → charger / SoC / plugged-in entities
//   #configuration/price      → electricity price entity + tariffs + currency
//   #configuration/targets    → SoC targets
//   #configuration/display    → plot / display settings
//   #configuration/system     → smart charging toggle + session reset
//
// Controller/MPC parameters (horizon, update interval, departure penalty,
// grid limit) stay on the Tuning page — same split as Heating Assistant.

import { showToast } from '../utils.js';
import { setPanelHash } from '../panel-hash.js';
import { buildSmartChargingControl, wireSmartChargingControl } from '../ui-smart-charging.js';

// ---------------------------------------------------------------------------
// Teal line-art icons (same design language as the panel logo: teal strokes on
// a transparent background). The vehicle icon's filled bolt deliberately
// echoes the filled bolt of the app logo; everything else is stroke-only.
// ---------------------------------------------------------------------------

const TEAL = '#00d4aa';

const ICONS = {
  // Side-view EV: continuous roofline, wheel cut-outs in the rocker line,
  // brand bolt on the door.
  vehicle: `<svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="M13 66 V59 Q13 54.5 17.5 53.5 L30 50.5 L39.5 38.5 Q42.5 35 47 35 H58 Q62.5 35 65.5 38.5 L74 50.5 L82.5 53.5 Q87 54.5 87 59 V66"
      fill="none" stroke="${TEAL}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M13 66 H17.5 M40.5 66 H59.5 M82.5 66 H87"
      fill="none" stroke="${TEAL}" stroke-width="5.5" stroke-linecap="round"/>
    <circle cx="29" cy="68" r="8" fill="none" stroke="${TEAL}" stroke-width="5"/>
    <circle cx="71" cy="68" r="8" fill="none" stroke="${TEAL}" stroke-width="5"/>
    <path d="M54.8 43 L46 54 H51.3 L49.8 61 L59.5 49.3 H53.7 Z" fill="${TEAL}" opacity="0.9"/>
  </svg>`,
  // Mains plug: two prongs, rounded body, trailing cable.
  sensors: `<svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="M38 27 V15 M62 27 V15" fill="none" stroke="${TEAL}" stroke-width="5.5" stroke-linecap="round"/>
    <path d="M33 27 H67 Q71 27 71 31 V45 A21 21 0 0 1 29 45 V31 Q29 27 33 27 Z"
      fill="none" stroke="${TEAL}" stroke-width="5.5" stroke-linejoin="round"/>
    <path d="M50 66 V73 Q50 80 43 80 H33" fill="none" stroke="${TEAL}" stroke-width="4.5"
      stroke-linecap="round" opacity="0.6"/>
  </svg>`,
  // Hourly spot price: axes with a piecewise-constant price line.
  price: `<svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="M20 20 V78 M20 78 H84" fill="none" stroke="${TEAL}" stroke-width="5" stroke-linecap="round" opacity="0.4"/>
    <polyline points="27,64 38,64 38,44 50,44 50,56 62,56 62,30 73,30 73,64 84,64"
      fill="none" stroke="${TEAL}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
  // Battery: charge bars at the current level, dotted marker at the target.
  targets: `<svg viewBox="0 0 100 100" aria-hidden="true">
    <rect x="13" y="35" width="60" height="30" rx="7" fill="none" stroke="${TEAL}" stroke-width="5.5"/>
    <path d="M80 44 V56" fill="none" stroke="${TEAL}" stroke-width="6.5" stroke-linecap="round"/>
    <path d="M24.5 44.5 V55.5 M34.5 44.5 V55.5" fill="none" stroke="${TEAL}" stroke-width="5.5"
      stroke-linecap="round" opacity="0.55"/>
    <path d="M58 41 V59" fill="none" stroke="${TEAL}" stroke-width="4.5" stroke-linecap="round"
      stroke-dasharray="2 5.5" opacity="0.95"/>
  </svg>`,
  // Monitor with a trend line on screen.
  display: `<svg viewBox="0 0 100 100" aria-hidden="true">
    <rect x="15" y="21" width="70" height="48" rx="6" fill="none" stroke="${TEAL}" stroke-width="5.5"/>
    <polyline points="26,58 40,42 52,50 74,31" fill="none" stroke="${TEAL}" stroke-width="5"
      stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M50 69 V77 M38 77 H62" fill="none" stroke="${TEAL}" stroke-width="5"
      stroke-linecap="round" opacity="0.6"/>
  </svg>`,
  // Power symbol: precise open arc (35° gap each side of vertical) + stem.
  system: `<svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="M63.2 36.2 A23 23 0 1 1 36.8 36.2" fill="none" stroke="${TEAL}" stroke-width="5.5" stroke-linecap="round"/>
    <path d="M50 19 V47" fill="none" stroke="${TEAL}" stroke-width="5.5" stroke-linecap="round"/>
  </svg>`,
};

// ---------------------------------------------------------------------------
// Charger types.  The kW ceiling mirrors CHARGER_TYPE_MAX_POWER_KW in
// const.py — the backend caps the effective charging power the model uses at
// this physical connection limit.
// ---------------------------------------------------------------------------

const CHARGER_TYPES = [
  { value: 'ac_1ph', label: 'AC single-phase (~7.4 kW)', maxKw: 7.4 },
  { value: 'ac_3ph', label: 'AC three-phase (~22 kW)', maxKw: 22.0 },
  { value: 'dc', label: 'DC fast charging', maxKw: null },
];

// ---------------------------------------------------------------------------
// Small DOM builders shared by every sub-page
// ---------------------------------------------------------------------------

function el(tag, className, html) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html != null) node.innerHTML = html;
  return node;
}

function escapeAttr(v) {
  return v != null ? String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;') : '';
}

function escapeHtml(v) {
  return v != null
    ? String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    : '';
}

function backNav(label, hash) {
  const nav = el('button', 'nav-back');
  nav.innerHTML = `<span class="nav-back__arrow">←</span> ${label}`;
  nav.addEventListener('click', () => { setPanelHash(hash); });
  return nav;
}

function sectionCard(title, desc) {
  const card = el('div', 'card config-section');
  if (title) card.appendChild(el('div', 'config-section__title', title));
  if (desc) card.appendChild(el('p', 'config-section__desc', desc));
  return card;
}

function configPageShell(container, { backLabel, backHash, title, description } = {}) {
  container.innerHTML = '';
  if (backLabel != null && backHash != null) {
    container.appendChild(backNav(backLabel, backHash));
  }
  if (title) {
    container.appendChild(el('div', 'section-header', title));
  }
  if (description) {
    container.appendChild(el('p', 'config-section__desc', description));
  }
  const body = el('div');
  container.appendChild(body);
  return { body };
}

function actionsBar(primaryLabel) {
  const row = el('div', 'tuning-actions');
  row.innerHTML = `
    <button class="btn-primary tuning-actions__btn" data-role="save">${primaryLabel}</button>
    <span class="tuning-actions__status" data-role="status"></span>
  `;
  return row;
}

function setStatus(statusEl, text, type = '') {
  statusEl.textContent = text;
  statusEl.className = 'tuning-actions__status';
  if (type) statusEl.classList.add(`tuning-actions__status--${type}`);
}

// A labelled numeric field bound to obj[key]. Empty input deletes the key so
// the value is left unchanged on save.
function numberField(obj, key, label, { step = 1, unit = '', hint = '', min, max, onChange } = {}) {
  const group = el('div', 'form-group');
  const val = obj[key];
  const minAttr = min != null ? ` min="${min}"` : '';
  const maxAttr = max != null ? ` max="${max}"` : '';
  group.innerHTML = `
    <label class="form-label">${label}</label>
    <input class="form-input" type="number" step="${step}"${minAttr}${maxAttr}
      value="${val != null ? val : ''}">
    <span class="form-hint">${unit ? unit + ' — ' : ''}${hint}</span>
  `;
  const input = group.querySelector('input');
  input.addEventListener('input', () => {
    if (input.value === '') { delete obj[key]; }
    else { obj[key] = Number(input.value); }
    if (onChange) onChange();
  });
  return group;
}

function textField(obj, key, label, { hint = '', placeholder = '' } = {}) {
  const group = el('div', 'form-group');
  group.innerHTML = `
    <label class="form-label">${label}</label>
    <input class="form-input" type="text" placeholder="${escapeAttr(placeholder)}"
      value="${escapeAttr(obj[key])}">
    <span class="form-hint">${hint}</span>
  `;
  const input = group.querySelector('input');
  input.addEventListener('input', () => {
    const v = input.value.trim();
    if (v === '') { delete obj[key]; return; }
    obj[key] = v;
  });
  return group;
}

function selectField(obj, key, label, options, { hint = '', def, onChange } = {}) {
  const group = el('div', 'form-group');
  const current = obj[key] != null ? obj[key] : def;
  const values = options.map((o) => o.value);
  // If the stored value is stale (not in the options list), snap to the first
  // valid option so the visible selection always reflects what will be saved.
  const effectiveCurrent = values.length > 0 && !values.some((v) => String(v) === String(current))
    ? values[0]
    : current;
  if (String(effectiveCurrent) !== String(obj[key])) obj[key] = String(effectiveCurrent);
  const opts = options.map((o) => {
    const sel = String(o.value) === String(effectiveCurrent) ? ' selected' : '';
    return `<option value="${o.value}"${sel}>${o.label}</option>`;
  }).join('');
  group.innerHTML = `
    <label class="form-label">${label}</label>
    <select class="form-input config-select">${opts}</select>
    <span class="form-hint">${hint}</span>
  `;
  const select = group.querySelector('select');
  select.addEventListener('change', () => {
    obj[key] = select.value;
    if (onChange) onChange(select.value);
  });
  return group;
}

function paramGrid(...fields) {
  const grid = el('div', 'tuning-params-grid tuning-params-grid--wide');
  fields.forEach((f) => f && grid.appendChild(f));
  return grid;
}

function loadingNode(text = 'Loading configuration…') {
  return el('div', 'loading', text);
}

// ---------------------------------------------------------------------------
// Searchable Home Assistant entity picker (modal)
// ---------------------------------------------------------------------------

function entityFriendlyName(hass, id) {
  return hass?.states?.[id]?.attributes?.friendly_name || id;
}

function openEntityPicker(root, hass, { title, domains, onSelect }) {
  const overlay = el('div', 'ha-modal-overlay');
  const modal = el('div', 'ha-modal');
  modal.innerHTML = `
    <div class="ha-modal__head">
      <span class="ha-modal__title">${title}</span>
      <button class="ha-modal__close" aria-label="Close" type="button">×</button>
    </div>
    <input class="form-input ha-modal__search" type="text" placeholder="Search entities…">
    <div class="ha-modal__list"></div>
  `;
  overlay.appendChild(modal);
  root.appendChild(overlay);

  const searchEl = modal.querySelector('.ha-modal__search');
  const listEl = modal.querySelector('.ha-modal__list');

  const entities = Object.entries(hass?.states || {})
    .filter(([id]) => domains.some((d) => id.startsWith(d + '.')))
    .map(([id, s]) => ({
      id,
      name: s.attributes?.friendly_name || id,
      state: s.state,
      unit: s.attributes?.unit_of_measurement || '',
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  function close() { overlay.remove(); }

  function draw(filterText) {
    const f = (filterText || '').trim().toLowerCase();
    listEl.innerHTML = '';
    const matches = entities.filter(
      (e) => !f || e.name.toLowerCase().includes(f) || e.id.toLowerCase().includes(f),
    );
    if (matches.length === 0) {
      listEl.appendChild(el('div', 'ha-modal__empty',
        domains.length ? `No ${domains.join(' / ')} entities found.` : 'No entities found.'));
      return;
    }
    matches.slice(0, 400).forEach((e) => {
      const row = el('button', 'ha-modal__row');
      row.type = 'button';
      row.innerHTML = `
        <span class="ha-modal__row-name">${escapeHtml(e.name)}</span>
        <span class="ha-modal__row-id">${escapeHtml(e.id)}</span>
        <span class="ha-modal__row-state">${escapeHtml(e.state)}${e.unit ? ' ' + escapeHtml(e.unit) : ''}</span>
      `;
      row.addEventListener('click', () => { close(); onSelect(e.id); });
      listEl.appendChild(row);
    });
  }

  modal.querySelector('.ha-modal__close').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  searchEl.addEventListener('input', () => draw(searchEl.value));
  draw('');
  setTimeout(() => searchEl.focus(), 30);
}

// Unified entity selector — one consistent design across the whole config UI.
// The configured entity is shown as a chip; a single "Choose…/Change…" button
// opens the searchable picker. Removing the chip clears the entity (saved as
// an empty string so the backend actually unsets it).
function entitySelectorField(root, hass, obj, key, label, domains, { hint = '', emptyText } = {}) {
  const group = el('div', 'form-group form-group--full');
  group.innerHTML = `
    <div class="config-list-editor__head">
      <span class="form-label">${label}</span>
      <button class="btn-secondary btn-sm" type="button" data-role="add"></button>
    </div>
    <div class="entity-chips" data-role="chips"></div>
    <span class="form-hint">${hint}</span>
  `;
  const chips = group.querySelector('[data-role="chips"]');
  const addBtn = group.querySelector('[data-role="add"]');
  const placeholder = emptyText || 'No entity selected.';

  function draw() {
    const id = obj[key];
    addBtn.textContent = id ? 'Change…' : 'Choose…';
    chips.innerHTML = '';
    if (!id) {
      chips.appendChild(el('div', 'config-empty config-empty--inline', placeholder));
      return;
    }
    const chip = el('span', 'entity-chip');
    chip.innerHTML = `<span class="entity-chip__label" title="${escapeAttr(id)}">${escapeHtml(entityFriendlyName(hass, id))}</span>`;
    const rm = el('button', 'entity-chip__remove', '×');
    rm.type = 'button';
    rm.title = 'Remove';
    rm.addEventListener('click', () => { obj[key] = ''; draw(); });
    chip.appendChild(rm);
    chips.appendChild(chip);
  }
  addBtn.addEventListener('click', () => {
    openEntityPicker(root, hass, {
      title: `Select ${label}`,
      domains,
      onSelect: (id) => { obj[key] = id; draw(); },
    });
  });
  draw();
  return group;
}

// ---------------------------------------------------------------------------
// Advisory-mode banner (shared by landing + sensors pages)
// ---------------------------------------------------------------------------

function buildAdvisoryCard(state, config) {
  if (!state.advisory_mode) return '';

  const entities = [
    { label: 'Charger entity', configured: state.has_charger_entity, value: config.charger_entity },
    { label: 'SoC sensor', configured: state.has_soc_sensor, value: config.soc_sensor },
    { label: 'Plugged-in sensor', configured: state.has_car_connected_sensor, value: config.car_connected_sensor },
  ];
  const missing = entities.filter(e => !e.configured).map(e => e.label);

  return `
    <div class="banner-advisory" style="margin-bottom:20px;padding:12px 16px;">
      <span class="banner-advisory__icon">&#9889;</span>
      <div class="banner-advisory__body">
        <div style="margin-bottom:8px;">
          <span class="banner-advisory__title" style="font-weight:700;font-size:12px;letter-spacing:0.08em;">ADVISORY MODE</span>
        </div>
        <p style="font-size:12px;line-height:1.6;margin-bottom:10px;">
          Smart charging is running in advisory mode &mdash; the system computes the optimal schedule
          but cannot control charging hardware.
          ${missing.length ? `<strong style="color:var(--text-primary);">Missing: ${missing.join(', ')}.</strong>` : ''}
          Configure the missing entities under <strong style="color:var(--text-primary);">Sensors &amp; Entities</strong>
          to enable automatic control.
        </p>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${entities.map(e => `
            <div style="display:flex;align-items:center;gap:8px;font-size:12px;">
              <span class="${e.configured ? 'text-accent' : 'text-red'}" style="font-size:14px;flex-shrink:0;">
                ${e.configured ? '&#10003;' : '&#10007;'}
              </span>
              <span style="color:${e.configured ? 'var(--text-primary)' : 'var(--text-secondary)'};">${e.label}</span>
              ${e.configured && e.value ? `<span class="text-dim" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(e.value)}</span>` : ''}
            </div>`).join('')}
        </div>
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Save helper — shared "Apply Changes" behaviour for every editor page.
// Sends `updates` via conn.updateConfig and reports progress in the actions
// bar; the fresh backend state keeps the panel's cached state in sync.
// ---------------------------------------------------------------------------

function wireApply(actions, conn, buildUpdates, { onSaved } = {}) {
  const statusEl = actions.querySelector('[data-role="status"]');
  actions.querySelector('[data-role="save"]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    let updates;
    try {
      updates = buildUpdates();
    } catch (err) {
      setStatus(statusEl, String(err.message || err), 'error');
      return;
    }
    if (!updates || Object.keys(updates).length === 0) {
      setStatus(statusEl, 'Nothing to apply.', '');
      return;
    }
    btn.disabled = true;
    setStatus(statusEl, 'Applying…', 'running');
    try {
      const result = await conn.updateConfig(updates);
      if (result == null) throw new Error('update_config failed');
      setStatus(statusEl, 'Applied.', 'success');
      if (onSaved) onSaved(updates);
    } catch (err) {
      setStatus(statusEl, 'Error: ' + (err.message || err), 'error');
    }
    btn.disabled = false;
  });
  return statusEl;
}

// Collect numeric working values into an updates dict. Missing/deleted keys
// are skipped (= leave unchanged in the backend).
function numberUpdates(working, keys) {
  const updates = {};
  for (const key of keys) {
    if (working[key] != null && !isNaN(Number(working[key]))) {
      updates[key] = Number(working[key]);
    }
  }
  return updates;
}

// ---------------------------------------------------------------------------
// Entry point / router
// ---------------------------------------------------------------------------

export function renderConfiguration(container, state, conn, hass, slug) {
  const parts = (slug || '').split('/').filter(Boolean);
  const page = parts[0] || '';

  if (page === 'vehicle') return renderVehicle(container, conn);
  if (page === 'sensors') return renderSensors(container, state, conn, hass);
  if (page === 'price') return renderPrice(container, conn, hass);
  if (page === 'targets') return renderTargets(container, conn);
  if (page === 'display') return renderDisplay(container, conn);
  if (page === 'system') return renderSystem(container, state, conn);
  return renderLanding(container, state, conn);
}

// ---------------------------------------------------------------------------
// Landing page — cards linking to each configuration area
// ---------------------------------------------------------------------------

const LANDING_CARDS = [
  {
    hash: '#configuration/vehicle',
    icon: ICONS.vehicle,
    title: 'Vehicle & Charger',
    desc: 'Battery capacity, charging power limits, efficiency and the charger connection type.',
  },
  {
    hash: '#configuration/sensors',
    icon: ICONS.sensors,
    title: 'Sensors & Entities',
    desc: 'The charger switch, state-of-charge sensor, plug/location sensors and car connectivity the controller reads.',
  },
  {
    hash: '#configuration/price',
    icon: ICONS.price,
    title: 'Electricity Price',
    desc: 'Spot-price entity, net tariff, surcharges and the display currency.',
  },
  {
    hash: '#configuration/targets',
    icon: ICONS.targets,
    title: 'Charge Targets',
    desc: 'Default departure target, minimum SoC floor and the car’s own charge limit.',
  },
  {
    hash: '#configuration/display',
    icon: ICONS.display,
    title: 'Display & Plots',
    desc: 'How much history and forecast the charts show. Decoupled from the controller horizon.',
  },
  {
    hash: '#configuration/system',
    icon: ICONS.system,
    title: 'System',
    desc: 'Enable or disable smart charging and reset the session counters.',
  },
];

function renderLanding(container, state, conn) {
  container.innerHTML = '';
  container.appendChild(el('div', 'section-header', 'CONFIGURATION'));
  container.appendChild(el(
    'p', 'config-section__desc',
    'Configure every part of the Charging Assistant here. Changes apply live — the schedule '
    + 'is recomputed with the new settings on the next refresh. Controller/MPC parameters '
    + '(horizon, update interval, departure penalty, grid limit) live on the Tuning page.',
  ));

  const advisory = el('div');
  container.appendChild(advisory);

  const grid = el('div', 'config-landing-grid');
  for (const c of LANDING_CARDS) {
    const card = el('div', 'card card--clickable config-landing-card');
    card.innerHTML = `
      <div class="config-landing-card__icon">${c.icon}</div>
      <div class="config-landing-card__body">
        <div class="config-landing-card__title">${c.title}</div>
        <div class="config-landing-card__desc">${c.desc}</div>
      </div>
      <div class="config-landing-card__chevron">›</div>
    `;
    card.addEventListener('click', () => { setPanelHash(c.hash); });
    grid.appendChild(card);
  }
  container.appendChild(grid);

  let config = {};
  function drawAdvisory(st) {
    advisory.innerHTML = buildAdvisoryCard(st, config);
  }
  drawAdvisory(state);
  conn.getConfig().then((cfg) => {
    config = cfg || {};
    drawAdvisory(state);
  });

  return {
    update(newState) { state = newState; drawAdvisory(state); },
    destroy() {},
  };
}

// ---------------------------------------------------------------------------
// Vehicle & Charger
// ---------------------------------------------------------------------------

function renderVehicle(container, conn) {
  const { body } = configPageShell(container, {
    backLabel: 'CONFIGURATION',
    backHash: '#configuration',
    title: 'VEHICLE & CHARGER',
    description: LANDING_CARDS.find((c) => c.hash === '#configuration/vehicle').desc,
  });
  body.appendChild(loadingNode());

  conn.getConfig().then((cfg) => {
    const config = cfg || {};
    const working = {
      ev_name: config.ev_name,
      battery_capacity: config.battery_capacity,
      max_charge_power: config.max_charge_power,
      min_charge_power: config.min_charge_power,
      charge_efficiency: config.charge_efficiency,
      charger_type: config.charger_type,
    };

    body.innerHTML = '';
    const actions = actionsBar('Apply Changes');
    body.appendChild(actions);

    const idCard = sectionCard('Vehicle',
      'The display name and usable battery capacity of your EV. The capacity is the amount '
      + 'of energy the optimizer plans with, so use the usable (net) figure, not the gross one.');
    idCard.appendChild(paramGrid(
      textField(working, 'ev_name', 'EV name', {
        placeholder: 'My EV', hint: 'Display name shown across the panel.',
      }),
      numberField(working, 'battery_capacity', 'Battery capacity', {
        step: 0.1, unit: 'kWh', min: 0.1,
        hint: 'Usable battery capacity.',
      }),
    ));
    body.appendChild(idCard);

    const chargerCard = sectionCard('Charger',
      'Power limits and efficiency of the charging path. The effective charging power the '
      + 'model uses is the configured maximum, capped at the physical limit of the selected '
      + 'connection type.');
    const derived = el('span', 'config-derived');
    const setDerived = () => {
      const t = CHARGER_TYPES.find((x) => x.value === working.charger_type) || CHARGER_TYPES[0];
      const maxP = Number(working.max_charge_power);
      if (isNaN(maxP)) { derived.textContent = ''; return; }
      const eff = t.maxKw != null ? Math.min(maxP, t.maxKw) : maxP;
      derived.textContent = eff < maxP
        ? `Effective max charging power = ${eff} kW (capped by the ${t.label} connection limit).`
        : `Effective max charging power = ${eff} kW.`;
    };
    chargerCard.appendChild(paramGrid(
      selectField(working, 'charger_type', 'Charger type', CHARGER_TYPES, {
        def: 'ac_1ph', hint: 'Connection type of your charger.', onChange: setDerived,
      }),
      numberField(working, 'max_charge_power', 'Max charge power', {
        step: 0.1, unit: 'kW', min: 0, onChange: setDerived,
        hint: 'Maximum charging power the car/charger supports.',
      }),
      numberField(working, 'min_charge_power', 'Min charge power', {
        step: 0.1, unit: 'kW', min: 0,
        hint: 'Minimum charging power when on (0 = can turn off completely).',
      }),
      numberField(working, 'charge_efficiency', 'Charge efficiency', {
        step: 0.01, min: 0, max: 1,
        hint: 'AC→battery efficiency, e.g. 0.92 for 92%.',
      }),
    ));
    chargerCard.appendChild(derived);
    setDerived();
    body.appendChild(chargerCard);

    wireApply(actions, conn, () => {
      const updates = numberUpdates(working,
        ['battery_capacity', 'max_charge_power', 'min_charge_power', 'charge_efficiency']);
      if (working.ev_name != null && String(working.ev_name).trim() !== '') {
        updates.ev_name = String(working.ev_name).trim();
      }
      if (working.charger_type) updates.charger_type = working.charger_type;
      return updates;
    });
  });

  return { update() {}, destroy() {} };
}

// ---------------------------------------------------------------------------
// Sensors & Entities
// ---------------------------------------------------------------------------

function renderSensors(container, state, conn, hass) {
  const { body } = configPageShell(container, {
    backLabel: 'CONFIGURATION',
    backHash: '#configuration',
    title: 'SENSORS & ENTITIES',
    description: LANDING_CARDS.find((c) => c.hash === '#configuration/sensors').desc,
  });
  body.appendChild(loadingNode());

  conn.getConfig().then((cfg) => {
    const config = cfg || {};
    const working = {
      charger_entity: config.charger_entity || '',
      soc_sensor: config.soc_sensor || '',
      car_connected_sensor: config.car_connected_sensor || '',
      at_home_sensor: config.at_home_sensor || '',
      car_link_source: config.car_link_source || config.car_online_sensor || '',
      car_telemetry_stale_seconds: config.car_telemetry_stale_seconds,
    };
    const carLinkEntityId = config.car_link_entity_id || '';

    body.innerHTML = '';
    body.appendChild(el('div', null, buildAdvisoryCard(state, config)));

    const actions = actionsBar('Apply Changes');
    body.appendChild(actions);

    const card = sectionCard('Charger & car sensors',
      'The entities the controller reads and drives. All are optional: without a charger '
      + 'entity the system runs in advisory mode (schedule only, no hardware control); '
      + 'without a SoC sensor the state of charge is set manually from the Overview page. '
      + 'Configure a link source (e.g. Tesla BLE Signal) and the integration creates a '
      + 'connected/not-connected binary sensor you can reuse in automations.');
    card.appendChild(paramGrid(
      entitySelectorField(container, hass, working, 'charger_entity', 'Charger entity',
        ['switch', 'input_boolean', 'number'],
        { hint: 'Entity the controller commands to start/stop charging. Leave empty for advisory mode.' }),
      entitySelectorField(container, hass, working, 'soc_sensor', 'SoC sensor',
        ['sensor'],
        { hint: 'Sensor reporting the battery state of charge (%).' }),
      entitySelectorField(container, hass, working, 'car_connected_sensor', 'Plugged-in sensor',
        ['binary_sensor'],
        { hint: 'ON = cable connected. Reports the cable only — OFF does not mean the car left home.' }),
      entitySelectorField(container, hass, working, 'at_home_sensor', 'At-home sensor',
        ['binary_sensor', 'device_tracker'],
        { hint: 'Binary sensor ON or device_tracker "home" = car at home but not necessarily plugged in.' }),
      entitySelectorField(container, hass, working, 'car_link_source', 'Link source sensor',
        ['binary_sensor', 'sensor'],
        { hint: 'Raw connectivity input, e.g. Tesla BLE Signal (RSSI). Unavailable = car out of range.' }),
      numberField(working, 'car_telemetry_stale_seconds', 'Link/SoC stale after', {
        step: 60, unit: 's', min: 60,
        hint: 'Mark the car offline when the link or SoC sensor has not updated for this long.',
      }),
    ));
    body.appendChild(card);

    const derivedCard = sectionCard('Car telemetry link entity',
      'Charging Assistant publishes a generic connected/not-connected binary sensor derived '
      + 'from the link source above. Use it in automations, dashboards, or other integrations.');
    const derivedNode = el('div', 'config-derived');
    derivedNode.style.marginTop = '8px';
    const refreshDerived = () => {
      const name = `${config.ev_name || state.ev_name || 'EV'} Car Telemetry Link`;
      if (carLinkEntityId) {
        derivedNode.innerHTML =
          `<strong style="color:var(--text-primary);">${escapeHtml(carLinkEntityId)}</strong>`
          + `<div class="text-dim" style="margin-top:6px;font-size:12px;">`
          + `${escapeHtml(name)} · ON when telemetry is live · OFF when the link source is unavailable or stale`
          + `</div>`;
      } else {
        derivedNode.innerHTML =
          `<span class="text-dim" style="font-size:12px;">`
          + `${escapeHtml(name)} will appear after the integration loads. `
          + `Configure a link source sensor above, apply, then reload the integration if needed.`
          + `</span>`;
      }
    };
    refreshDerived();
    derivedCard.appendChild(derivedNode);
    body.appendChild(derivedCard);

    wireApply(actions, conn, () => {
      const updates = {
        charger_entity: working.charger_entity || '',
        soc_sensor: working.soc_sensor || '',
        car_connected_sensor: working.car_connected_sensor || '',
        at_home_sensor: working.at_home_sensor || '',
        car_link_source: working.car_link_source || '',
      };
      const stale = Number(working.car_telemetry_stale_seconds);
      if (!isNaN(stale) && stale >= 60) {
        updates.car_telemetry_stale_seconds = stale;
      }
      return updates;
    });
  });

  return { update() {}, destroy() {} };
}

// ---------------------------------------------------------------------------
// Electricity Price
// ---------------------------------------------------------------------------

function renderPrice(container, conn, hass) {
  const { body } = configPageShell(container, {
    backLabel: 'CONFIGURATION',
    backHash: '#configuration',
    title: 'ELECTRICITY PRICE',
    description: LANDING_CARDS.find((c) => c.hash === '#configuration/price').desc,
  });
  body.appendChild(loadingNode());

  conn.getConfig().then((cfg) => {
    const config = cfg || {};
    const working = {
      price_entity: config.price_entity || '',
      price_net_tariff: config.price_net_tariff,
      price_spot_surcharge: config.price_spot_surcharge,
      currency: config.currency,
    };

    body.innerHTML = '';
    const actions = actionsBar('Apply Changes');
    body.appendChild(actions);

    const entityCard = sectionCard('Price source',
      'The sensor reporting the spot price and its forecast (e.g. a Nordpool or Energi Data '
      + 'Service sensor). Smart charging needs this to plan the cheapest hours.');
    entityCard.appendChild(paramGrid(
      entitySelectorField(container, hass, working, 'price_entity', 'Electricity price entity',
        ['sensor'],
        { hint: 'Sensor with the spot price and forecast attributes.' }),
    ));
    body.appendChild(entityCard);

    const costCard = sectionCard('True grid cost',
      'Fixed adders applied on top of the raw spot price so the optimizer plans with what a '
      + 'kWh actually costs you. Both use the same currency unit per kWh as the price entity.');
    costCard.appendChild(paramGrid(
      numberField(working, 'price_net_tariff', 'Net tariff adder', {
        step: 0.001, unit: '/kWh',
        hint: 'Fixed grid/net tariff added to the spot price.',
      }),
      numberField(working, 'price_spot_surcharge', 'Spot surcharge', {
        step: 0.001, unit: '/kWh',
        hint: 'Supplier surcharge/taxes on top of the spot price.',
      }),
      textField(working, 'currency', 'Currency symbol', {
        placeholder: 'auto-detect',
        hint: 'Display currency (e.g. kr, €, $). Leave empty to auto-detect from the price entity.',
      }),
    ));
    body.appendChild(costCard);

    wireApply(actions, conn, () => {
      const updates = numberUpdates(working, ['price_net_tariff', 'price_spot_surcharge']);
      updates.price_entity = working.price_entity || '';
      updates.currency = working.currency != null ? String(working.currency).trim() : '';
      return updates;
    });
  });

  return { update() {}, destroy() {} };
}

// ---------------------------------------------------------------------------
// Charge Targets
// ---------------------------------------------------------------------------

function renderTargets(container, conn) {
  const { body } = configPageShell(container, {
    backLabel: 'CONFIGURATION',
    backHash: '#configuration',
    title: 'CHARGE TARGETS',
    description: LANDING_CARDS.find((c) => c.hash === '#configuration/targets').desc,
  });
  body.appendChild(loadingNode());

  conn.getConfig().then((cfg) => {
    const config = cfg || {};
    const working = {
      target_soc: config.target_soc,
      min_soc: config.min_soc,
      car_max_soc: config.car_max_soc,
    };

    body.innerHTML = '';
    const actions = actionsBar('Apply Changes');
    body.appendChild(actions);

    const card = sectionCard('State-of-charge targets',
      'Defaults used by the optimizer. One-off departures and recurring schedules on the '
      + 'Schedule page can override the departure target per trip.');
    card.appendChild(paramGrid(
      numberField(working, 'target_soc', 'Target SoC at departure', {
        step: 1, unit: '%', min: 0, max: 100,
        hint: 'Default target when no departure-specific target is set.',
      }),
      numberField(working, 'min_soc', 'Minimum SoC', {
        step: 1, unit: '%', min: 0, max: 100,
        hint: 'The battery is never scheduled below this level.',
      }),
      numberField(working, 'car_max_soc', 'Car charge limit', {
        step: 1, unit: '%', min: 0, max: 100,
        hint: 'The charge limit set in your car/charger app. 100 if you always charge to full.',
      }),
    ));
    body.appendChild(card);

    wireApply(actions, conn, () => {
      const updates = numberUpdates(working, ['target_soc', 'min_soc', 'car_max_soc']);
      if (updates.min_soc != null) {
        const target = updates.target_soc != null ? updates.target_soc : Number(config.target_soc);
        if (!isNaN(target) && updates.min_soc > target) {
          throw new Error('Minimum SoC cannot exceed the departure target.');
        }
      }
      return updates;
    });
  });

  return { update() {}, destroy() {} };
}

// ---------------------------------------------------------------------------
// Display & Plots
// ---------------------------------------------------------------------------

function renderDisplay(container, conn) {
  const { body } = configPageShell(container, {
    backLabel: 'CONFIGURATION',
    backHash: '#configuration',
    title: 'DISPLAY & PLOTS',
    description: LANDING_CARDS.find((c) => c.hash === '#configuration/display').desc,
  });
  body.appendChild(loadingNode());

  conn.getConfig().then((cfg) => {
    const config = cfg || {};
    const working = {
      plot_history_hours: config.plot_history_hours,
      plot_forecast_hours: config.plot_forecast_hours,
    };

    body.innerHTML = '';
    const actions = actionsBar('Apply Changes');
    body.appendChild(actions);

    const card = sectionCard('Chart windows',
      'These control only the dashboard plots — never the controller. The Overview timeline '
      + 'and the Tuning plan charts use these windows; the forecast window is additionally '
      + 'capped by the controller horizon set on the Tuning page.');
    card.appendChild(paramGrid(
      numberField(working, 'plot_history_hours', 'History window', {
        step: 1, unit: 'h', min: 1,
        hint: 'How far back the recorded history is drawn.',
      }),
      numberField(working, 'plot_forecast_hours', 'Forecast window', {
        step: 1, unit: 'h', min: 1,
        hint: 'How far ahead the plan/forecast is drawn.',
      }),
    ));
    body.appendChild(card);

    wireApply(actions, conn, () =>
      numberUpdates(working, ['plot_history_hours', 'plot_forecast_hours']));
  });

  return { update() {}, destroy() {} };
}

// ---------------------------------------------------------------------------
// System — smart charging toggle + session reset
// ---------------------------------------------------------------------------

function renderSystem(container, state, conn) {
  const { body } = configPageShell(container, {
    backLabel: 'CONFIGURATION',
    backHash: '#configuration',
    title: 'SYSTEM',
    description: LANDING_CARDS.find((c) => c.hash === '#configuration/system').desc,
  });

  const smartCard = sectionCard('Smart charging',
    'Automatically computes the optimal charging schedule from the price forecast. '
    + 'When disabled, no schedule is computed and the charger is left alone.');
  const smartBody = el('div');
  smartCard.appendChild(smartBody);
  body.appendChild(smartCard);

  function drawSmartCharging() {
    smartBody.innerHTML = `
      ${buildSmartChargingControl(state, conn)}
      ${state.advisory_mode ? `
      <p style="font-size:11px;color:var(--warning);margin:10px 0 0;">
        Advisory mode &mdash; schedule only, no charger control
      </p>` : ''}
    `;
    const powerBtn = smartBody.querySelector('#smart-charging-power-btn');
    powerBtn?.addEventListener('click', async () => {
      const next = !state.system_enabled;
      if (next && !state.has_price_entity) {
        showToast('Configure an electricity price entity first to enable smart charging.', 'error');
        return;
      }
      powerBtn.disabled = true;
      try {
        const result = await conn.setSmartCharging(next);
        if (result == null) throw new Error('setSmartCharging failed');
        showToast(`Smart charging ${next ? 'enabled' : 'disabled'}.`);
        const newState = await conn.getState();
        if (newState) { state = newState; drawSmartCharging(); }
      } catch (err) {
        showToast('Failed to update smart charging.', 'error');
        powerBtn.disabled = false;
      }
    });
  }
  drawSmartCharging();

  const sessionCard = sectionCard('Session',
    'Resets the session energy and cost counters.'
    + (state.advisory_mode ? ' In advisory mode these track the estimated values from the optimal schedule.' : ''));
  const resetBtn = el('button', 'btn-danger', '&#9888; Reset Session');
  resetBtn.addEventListener('click', async () => {
    if (!window.confirm('Reset session energy and cost counters? This cannot be undone.')) return;
    resetBtn.disabled = true;
    resetBtn.textContent = 'Resetting…';
    try {
      await conn.resetSession();
      showToast('Session reset successfully.');
    } catch (err) {
      showToast('Failed to reset session.', 'error');
    } finally {
      resetBtn.disabled = false;
      resetBtn.innerHTML = '&#9888; Reset Session';
    }
  });
  sessionCard.appendChild(resetBtn);
  body.appendChild(sessionCard);

  return {
    update(newState) { state = newState; drawSmartCharging(); },
    destroy() {},
  };
}
