/**
 * configuration.js — EV Configuration page.
 * Shows advisory mode status, entity config, smart charging toggle, session reset.
 */

import { buildSmartChargingControl } from './overview.js';
import { formatPrice, currencySymbol } from '../utils.js';

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.style.cssText = `
    position:fixed;bottom:24px;right:24px;z-index:9999;
    padding:12px 20px;border-radius:6px;font-size:13px;font-weight:600;
    background:${ type === 'success' ? '#00d4aa' : '#f44336' };
    color:${ type === 'success' ? '#0d1117' : '#fff' };
    box-shadow:0 4px 16px rgba(0,0,0,0.4);pointer-events:none;
  `;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

function infoRow(label, value, opts = {}) {
  const display = value != null && value !== '' ? String(value) : '&mdash;';
  const color   = opts.color || '#e8eaed';
  const missing = !value;
  return `
    <div style="display:flex;align-items:baseline;justify-content:space-between;
                padding:10px 0;border-bottom:1px solid #2a2f38;">
      <span style="font-size:11px;font-weight:600;letter-spacing:0.06em;
                   text-transform:uppercase;color:#6b7280;">
        ${ opts.indicator ? `<span style="color:${missing ? '#6b7280' : '#00d4aa'};margin-right:6px;">${missing ? '&#9675;' : '&#10003;'}</span>` : '' }
        ${label}
      </span>
      <span style="font-family:'JetBrains Mono',monospace;font-size:12px;
                   color:${missing ? '#6b7280' : color};text-align:right;max-width:60%;word-break:break-all;">${display}</span>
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

  const plugColor  = pluggedIn ? '#00d4aa' : '#ff9800';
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
            <strong style="color:${advisory ? '#ff9800' : '#e8eaed'};">${advisory ? 'Yes' : 'No'}</strong>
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
    <div style="background:rgba(255,152,0,0.08);border-left:3px solid #ff9800;
                border-radius:4px;padding:12px 16px;margin-bottom:20px;">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
        <span style="font-size:16px;line-height:1;">&#9889;</span>
        <span style="font-weight:700;font-size:12px;color:#ff9800;letter-spacing:0.08em;">ADVISORY MODE</span>
      </div>
      <p style="font-size:12px;color:#9aa0a8;line-height:1.6;margin-bottom:10px;">
        Smart charging is running in advisory mode — the system computes the optimal schedule
        but cannot control charging hardware.
        ${ missing.length ? `<strong style="color:#e8eaed;">Missing: ${missing.join(', ')}.</strong>` : '' }
        To enable automatic control, go to
        <strong style="color:#e8eaed;">Settings &rarr; Devices &amp; Services &rarr; Charging Assistant &rarr; Configure</strong>.
      </p>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${ entities.map(e => `
          <div style="display:flex;align-items:center;gap:8px;font-size:12px;">
            <span style="color:${ e.configured ? '#00d4aa' : '#f44336' };font-size:14px;flex-shrink:0;">
              ${ e.configured ? '&#10003;' : '&#10007;' }
            </span>
            <span style="color:${ e.configured ? '#e8eaed' : '#9aa0a8' };">${e.label}</span>
            ${ e.configured && e.value ? `<span style="color:#6b7280;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${e.value}</span>` : '' }
          </div>`).join('') }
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

  const evName     = state.ev_name || config.ev_name || '&mdash;';
  const batCap     = state.battery_capacity_kwh  ?? config.battery_capacity  ?? null;
  const maxPower   = state.max_charge_power_kw   ?? config.max_charge_power  ?? null;
  const enabled    = Boolean(state.system_enabled);

  container.innerHTML = `
    <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0 0 20px;">EV Configuration</h2>

    ${buildAdvisoryCard(state, config)}

    ${buildSystemStatusCard(state)}

    <div style="display:flex;flex-direction:column;gap:16px;">

      <div class="card">
        <div class="card-header"><span class="card-title">Vehicle &amp; Integration</span></div>
        <div class="card-body">
          ${infoRow('EV Name', evName)}
          ${infoRow('Battery Capacity', batCap != null ? batCap + ' kWh' : null)}
          ${infoRow('Max Charge Power', maxPower != null ? maxPower + ' kW' : null)}
          ${infoRow('Charger Entity',   config.charger_entity,       { indicator: true })}
          ${infoRow('SoC Sensor',       config.soc_sensor,           { indicator: true })}
          ${infoRow('Plugged-In Sensor', config.car_connected_sensor, { indicator: true })}
          ${infoRow('Price Entity',      config.price_entity,         { indicator: true })}
          <p style="font-size:11px;color:#6b7280;margin-top:14px;line-height:1.6;">
            The plugged-in sensor reports cable connection only &mdash; OFF means not plugged in, not that the car left home.
            Price forecasts and charging schedules are still computed while unplugged.
          </p>
          <p style="font-size:11px;color:#6b7280;margin-top:8px;line-height:1.6;">
            To change entities, go to
            <strong style="color:#9aa0a8;">Settings &rarr; Devices &amp; Services &rarr; Charging Assistant &rarr; Configure</strong>.
            To change price and tuning parameters, go to the
            <strong style="color:#9aa0a8;">Tuning</strong> page.
          </p>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">Smart Charging</span></div>
        <div class="card-body">
          <p class="toggle-sublabel" style="margin-bottom:16px;text-align:center;">
            Automatically compute optimal schedule from price forecast
          </p>
          <div style="display:flex;justify-content:center;margin-bottom:12px;">
            ${buildSmartChargingControl(state, conn)}
          </div>
          <p style="font-size:11px;color:#6b7280;margin-top:12px;text-align:center;">
            Current status:
            <strong style="color:${ enabled ? '#00d4aa' : '#f44336' };">${ enabled ? 'ENABLED' : 'DISABLED' }</strong>
            ${ state.advisory_mode ? '&nbsp;&middot;&nbsp;<span style="color:#ff9800;">Advisory mode &mdash; schedule only</span>' : '' }
          </p>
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

  const powerBtn = container.querySelector('#smart-charging-power-btn');
  powerBtn?.addEventListener('click', async () => {
    const nowEnabled = Boolean(state.system_enabled);
    const next       = !nowEnabled;

    if (next && !state.has_price_entity) {
      showToast('Configure an electricity price entity in Tuning to enable smart charging.', 'error');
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
