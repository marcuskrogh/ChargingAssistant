/**
 * configuration.js — EV Configuration page.
 * Central place to configure the integration: vehicle, sensors, economics,
 * SoC targets and plot ranges are all editable here and persist via
 * conn.updateConfig(). Also hosts the smart-charging toggle and session reset.
 */

import { buildSmartChargingControl } from './overview.js';
import { formatPrice, currencySymbol } from '../utils.js';

const CHARGER_TYPES = [
  { value: 'ac_1ph', label: 'AC single-phase (~7.4 kW)' },
  { value: 'ac_3ph', label: 'AC three-phase (~22 kW)' },
  { value: 'dc',     label: 'DC fast charging' },
];

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast toast--${type === 'success' ? 'success' : 'error'}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

// ── Editable field definitions ───────────────────────────────────────────────
// Pure-configuration fields: system/sensors/economic params + SoC targets and
// plot ranges. Controller/MPC params (horizon, update_interval, departure
// penalty, grid_limit) stay on the Tuning page.

const FIELD_SECTIONS = [
  {
    title: 'Vehicle',
    fields: [
      { id: 'ev_name', label: 'EV name', type: 'text', configKey: 'ev_name', stateKey: 'ev_name',
        description: 'Display name for your vehicle.' },
      { id: 'battery_capacity', label: 'Battery capacity (kWh)', type: 'number', min: 1, max: 300, step: 0.1,
        configKey: 'battery_capacity',
        description: 'Usable battery capacity in kWh.' },
      { id: 'max_charge_power', label: 'Max charge power (kW)', type: 'number', min: 0, max: 350, step: 0.1,
        configKey: 'max_charge_power',
        description: 'Maximum charging power the car/charger supports.' },
      { id: 'min_charge_power', label: 'Min charge power (kW)', type: 'number', min: 0, max: 50, step: 0.1,
        configKey: 'min_charge_power',
        description: 'Minimum charging power (0 = can turn off completely).' },
      { id: 'charge_efficiency', label: 'Charge efficiency (0–1)', type: 'number', min: 0.5, max: 1, step: 0.01,
        configKey: 'charge_efficiency',
        description: 'AC→battery efficiency, e.g. 0.92 for 92%.' },
      { id: 'charger_type', label: 'Charger type', type: 'select', configKey: 'charger_type',
        options: CHARGER_TYPES,
        description: 'Connection type of your charger.' },
    ],
  },
  {
    title: 'Sensors & entities',
    fields: [
      { id: 'charger_entity', label: 'Charger entity', type: 'text', configKey: 'charger_entity', indicator: true,
        description: 'HA entity_id controlling the charger (switch/number). Leave empty for advisory mode.' },
      { id: 'soc_sensor', label: 'SoC sensor', type: 'text', configKey: 'soc_sensor', indicator: true,
        description: 'HA sensor entity_id reporting battery state of charge (%).' },
      { id: 'car_connected_sensor', label: 'Plugged-in sensor', type: 'text', configKey: 'car_connected_sensor', indicator: true,
        description: 'binary_sensor entity_id for cable connection (ON = plugged in).' },
      { id: 'price_entity', label: 'Electricity price entity', type: 'text', configKey: 'price_entity', indicator: true,
        description: 'Sensor reporting the spot price + forecast (e.g. sensor.nordpool_kwh_se3).' },
    ],
  },
  {
    title: 'Economics',
    fields: [
      { id: 'currency', label: 'Currency symbol', type: 'text', configKey: 'currency', stateKey: 'currency',
        description: 'Display currency (e.g. kr, €, $). Leave empty to auto-detect.' },
      { id: 'price_net_tariff', label: 'Net tariff adder (/kWh)', type: 'number', min: -1, max: 2, step: 0.001,
        configKey: 'price_net_tariff',
        description: 'Fixed adder applied to spot price for true grid cost.' },
      { id: 'price_spot_surcharge', label: 'Spot surcharge (/kWh)', type: 'number', min: -1, max: 2, step: 0.001,
        configKey: 'price_spot_surcharge',
        description: 'Additional surcharge on top of spot price.' },
    ],
  },
  {
    title: 'Charge targets',
    fields: [
      { id: 'target_soc', label: 'Target SoC at departure (%)', type: 'number', min: 0, max: 100, step: 1,
        configKey: 'target_soc', stateKey: 'target_soc_pct',
        description: 'Default SoC target if no one-off departure is set.' },
      { id: 'min_soc', label: 'Minimum SoC (%)', type: 'number', min: 0, max: 100, step: 1,
        configKey: 'min_soc', stateKey: 'min_soc_pct',
        description: 'Battery will never be scheduled below this level.' },
      { id: 'car_max_soc', label: 'Car charge limit (%)', type: 'number', min: 50, max: 100, step: 1,
        configKey: 'car_max_soc',
        description: 'The maximum charge level set in your car/charger app. Set to 100 if you always charge to full.' },
    ],
  },
  {
    title: 'Plot ranges',
    fields: [
      { id: 'plot_history_hours', label: 'Plot history hours', type: 'number', min: 1, max: 72, step: 1,
        configKey: 'plot_history_hours',
        description: 'How many past hours to show in history charts.' },
      { id: 'plot_forecast_hours', label: 'Plot forecast hours', type: 'number', min: 1, max: 72, step: 1,
        configKey: 'plot_forecast_hours',
        description: 'How many future hours to show in forecast charts.' },
    ],
  },
];

const ALL_FIELDS = FIELD_SECTIONS.flatMap(s => s.fields);

function fieldValue(field, config, state) {
  let raw = null;
  if (field.configKey && config[field.configKey] != null) raw = config[field.configKey];
  else if (field.stateKey && state[field.stateKey] != null) raw = state[field.stateKey];
  if (raw == null) return '';
  return raw;
}

function escapeAttr(v) {
  return String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fieldHtml(f, config, state) {
  const val = fieldValue(f, config, state);
  const missing = !val && val !== 0;
  const dot = f.indicator
    ? `<span style="color:${missing ? '#6b7280' : '#00d4aa'};margin-right:6px;">${missing ? '&#9675;' : '&#10003;'}</span>`
    : '';

  let control;
  if (f.type === 'select') {
    const opts = f.options.map(o =>
      `<option value="${o.value}" ${String(val) === o.value ? 'selected' : ''}>${o.label}</option>`
    ).join('');
    control = `<select class="form-input" id="config-${f.id}">${opts}</select>`;
  } else {
    control = `<input
      type="${f.type}" class="form-input" id="config-${f.id}"
      ${ f.type === 'number' && f.min  != null ? `min="${f.min}"` : '' }
      ${ f.type === 'number' && f.max  != null ? `max="${f.max}"` : '' }
      ${ f.type === 'number' && f.step != null ? `step="${f.step}"` : '' }
      value="${escapeAttr(val)}"
      placeholder="${escapeAttr(f.description || '')}">`;
  }

  return `
    <div class="form-group">
      <label class="form-label" for="config-${f.id}">${dot}${f.label}</label>
      ${control}
      ${ f.description ? `<small style="font-size:10px;color:#6b7280;">${f.description}</small>` : '' }
    </div>
  `;
}

function buildSystemStatusCard(state) {
  const pluggedIn    = Boolean(state.plugged_in ?? state.car_connected);
  const carReachable = Boolean(state.car_reachable);
  const smartOn      = Boolean(state.system_enabled);
  const advisory     = Boolean(state.advisory_mode);
  const currency     = currencySymbol(state);
  const priceNow     = state.price_now != null ? formatPrice(state.price_now, currency) : null;

  const plugColor  = pluggedIn ? 'var(--accent)' : 'var(--warning)';
  const plugLabel  = pluggedIn ? 'PLUGGED IN' : 'NOT PLUGGED IN';
  const reachColor = carReachable ? '#00d4aa' : '#9aa0a8';
  const reachLabel = carReachable ? 'REACHABLE' : 'OFFLINE';
  const smartColor = smartOn ? '#00d4aa' : '#6b7280';
  const smartLabel = smartOn ? 'ON' : 'OFF';
  const advisoryNote = advisory
    ? 'schedule computed, no hardware control'
    : 'full automatic control when entities configured';

  function statusRow(label, value, color, showDot = true) {
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <span style="font-size:11px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#6b7280;">${label}</span>
        <span style="display:flex;align-items:center;gap:6px;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:600;color:${color};white-space:nowrap;">
          ${ showDot ? `<span style="width:7px;height:7px;border-radius:50%;background:${color};flex-shrink:0;"></span>` : '' }
          ${value}
        </span>
      </div>`;
  }

  return `
    <div style="background:rgba(0,212,170,0.06);border-left:3px solid #00d4aa;
                border-radius:4px;padding:12px 16px;margin-bottom:20px;">
      <div style="font-weight:700;font-size:11px;color:#e8eaed;letter-spacing:0.08em;margin-bottom:10px;">SYSTEM STATUS</div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${statusRow('Plug status', plugLabel, plugColor)}
        ${statusRow('Car data', reachLabel, reachColor)}
        ${statusRow('Smart charging', smartLabel, smartColor)}
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;">
          <span style="font-size:11px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#6b7280;flex-shrink:0;">Advisory mode</span>
          <span style="font-family:'JetBrains Mono',monospace;font-size:11px;text-align:right;color:#9aa0a8;line-height:1.5;">
            <strong style="color:var(${advisory ? '--warning' : '--text-primary'});">${advisory ? 'Yes' : 'No'}</strong>
            &mdash; ${advisoryNote}
          </span>
        </div>
        ${ priceNow ? statusRow('Electricity price', priceNow, '#e8eaed', false) : '' }
      </div>
    </div>
  `;
}

function buildAdvisoryCard(state, config) {
  if (!state.advisory_mode) return '';

  const entities = [
    { label: 'Charger Entity',        configured: state.has_charger_entity,       value: config.charger_entity },
    { label: 'SoC Sensor',            configured: state.has_soc_sensor,           value: config.soc_sensor },
    { label: 'Car Plugged-In Sensor', configured: state.has_car_connected_sensor, value: config.car_connected_sensor },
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
          Smart charging is running in advisory mode — the system computes the optimal schedule
          but cannot control charging hardware.
          ${ missing.length ? `<strong style="color:var(--text-primary);">Missing: ${missing.join(', ')}.</strong>` : '' }
          Configure the missing entities right here on this page (Sensors &amp; entities below) to enable automatic control.
        </p>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${ entities.map(e => `
            <div style="display:flex;align-items:center;gap:8px;font-size:12px;">
              <span class="${e.configured ? 'text-accent' : 'text-red'}" style="font-size:14px;flex-shrink:0;">
                ${ e.configured ? '&#10003;' : '&#10007;' }
              </span>
              <span style="color:${ e.configured ? 'var(--text-primary)' : 'var(--text-secondary)' };">${e.label}</span>
              ${ e.configured && e.value ? `<span class="text-dim" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${e.value}</span>` : '' }
            </div>`).join('') }
        </div>
      </div>
    </div>
  `;
}

export async function renderConfiguration(container, state, conn) {
  container.innerHTML = `<div class="loading">Loading configuration...</div>`;

  let config = {};
  try {
    config = (await conn.getConfig()) || {};
  } catch (e) {
    console.warn('[configuration] getConfig failed:', e);
  }

  const sectionsHtml = FIELD_SECTIONS.map(sec => `
    <div style="margin-bottom:6px;">
      <div style="font-size:11px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#6b7280;margin:6px 0 10px;">${sec.title}</div>
      ${ sec.fields.map(f => fieldHtml(f, config, state)).join('') }
    </div>
  `).join('');

  container.innerHTML = `
    <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0 0 20px;">EV Configuration</h2>

    ${buildAdvisoryCard(state, config)}

    ${buildSystemStatusCard(state)}

    <div style="display:flex;flex-direction:column;gap:16px;">

      <div class="card">
        <div class="card-header"><span class="card-title">Vehicle &amp; Integration</span></div>
        <div class="card-body">
          <form id="config-form" autocomplete="off">
            ${sectionsHtml}
            <p style="font-size:11px;color:#6b7280;margin:4px 0 14px;line-height:1.6;">
              The plugged-in sensor reports cable connection only &mdash; OFF means not plugged in, not that the car left home.
              Price forecasts and charging schedules are still computed while unplugged.
              Controller/MPC parameters (horizon, update interval, departure penalty, grid limit) live on the
              <strong style="color:#9aa0a8;">Tuning</strong> page.
            </p>
            <button type="submit" class="btn-primary" id="btn-save-config">Save</button>
          </form>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">Smart Charging</span></div>
        <div class="card-body">
          <p class="toggle-sublabel" style="margin-bottom:12px;">
            Automatically compute optimal schedule from price forecast
          </p>
          ${buildSmartChargingControl(state, conn)}
          ${ state.advisory_mode ? `
          <p style="font-size:11px;color:var(--warning);margin-top:10px;">
            Advisory mode &mdash; schedule only, no charger control
          </p>` : '' }
        </div>
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">Session</span></div>
        <div class="card-body">
          <p style="font-size:12px;color:#9aa0a8;margin-bottom:14px;">
            Resets the session energy and cost counters.
            ${ state.advisory_mode ? 'In advisory mode these track the estimated values from the optimal schedule.' : '' }
          </p>
          <button class="btn-danger" id="btn-reset-session">&#9888; Reset Session</button>
        </div>
      </div>
    </div>
  `;

  // ── Save config form ───────────────────────────────────────────────────────
  const form = container.querySelector('#config-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = container.querySelector('#btn-save-config');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

    const updates = {};
    for (const f of ALL_FIELDS) {
      const input = container.querySelector(`#config-${f.id}`);
      if (!input) continue;
      const v = input.value;
      if (v === '' || v == null) continue;          // only send non-empty fields
      if (f.type === 'number') {
        const num = parseFloat(v);
        if (isNaN(num)) continue;
        updates[f.configKey] = num;
      } else {
        updates[f.configKey] = String(v).trim();
      }
    }

    try {
      const result = await conn.updateConfig(updates);
      if (result == null) throw new Error('updateConfig failed');
      showToast('Configuration saved.');
      const newState = await conn.getState();
      renderConfiguration(container, newState, conn);
    } catch (err) {
      showToast('Failed to save configuration.', 'error');
      console.error('[configuration] save failed:', err);
      if (btn) { btn.disabled = false; btn.textContent = 'Save'; }
    }
  });

  // ── Smart charging toggle ──────────────────────────────────────────────────
  const powerBtn = container.querySelector('#smart-charging-power-btn');
  powerBtn?.addEventListener('click', async () => {
    const nowEnabled = Boolean(state.system_enabled);
    const next       = !nowEnabled;

    if (next && !state.has_price_entity) {
      showToast('Configure an electricity price entity above to enable smart charging.', 'error');
      return;
    }

    powerBtn.disabled = true;
    try {
      const result = await conn.setSmartCharging(next);
      if (result == null) throw new Error('setSmartCharging failed');
      showToast(`Smart charging ${ next ? 'enabled' : 'disabled' }.`);
      const newState = await conn.getState();
      renderConfiguration(container, newState, conn);
    } catch (err) {
      showToast('Failed to update smart charging.', 'error');
      powerBtn.disabled = !nowEnabled && !state.has_price_entity;
    }
  });

  // ── Session reset ──────────────────────────────────────────────────────────
  const resetBtn = container.querySelector('#btn-reset-session');
  resetBtn?.addEventListener('click', async () => {
    if (!confirm('Reset session energy and cost counters? This cannot be undone.')) return;
    resetBtn.disabled = true; resetBtn.textContent = 'Resetting...';
    try {
      await conn.resetSession();
      showToast('Session reset successfully.');
    } catch (err) {
      showToast('Failed to reset session.', 'error');
    } finally {
      resetBtn.disabled = false; resetBtn.textContent = '⚠ Reset Session';
    }
  });
}
