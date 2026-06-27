/**
 * configuration.js — EV Configuration page.
 * Shows advisory mode status, entity config, smart charging toggle,
 * session reset, and system info.
 */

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

function buildAdvisoryCard(state, config) {
  if (!state.advisory_mode) return '';

  const entities = [
    { label: 'Charger Entity',       configured: state.has_charger_entity,       value: config.charger_entity,       role: 'automatic hardware control' },
    { label: 'SoC Sensor',           configured: state.has_soc_sensor,           value: config.soc_sensor,           role: 'battery level readings' },
    { label: 'Car Connected Sensor', configured: state.has_car_connected_sensor, value: config.car_connected_sensor, role: 'connection detection' },
  ];

  const allConfigured = entities.every(e => e.configured);

  return `
    <div style="background:rgba(255,152,0,0.08);border:1px solid rgba(255,152,0,0.35);
                border-radius:8px;padding:18px;margin-bottom:24px;">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
        <span style="font-size:18px;">&#9889;</span>
        <span style="font-weight:700;font-size:13px;color:#ff9800;letter-spacing:0.06em;">ADVISORY MODE</span>
      </div>
      <p style="font-size:12px;color:#9aa0a8;line-height:1.7;margin-bottom:14px;">
        Charging Assistant is running without full hardware integration.
        The optimal charging schedule is computed and shown on the
        <strong style="color:#e8eaed;">Overview</strong> page &mdash; follow it manually to save on electricity costs.
        Configure the missing entities below (Settings &rarr; Devices &amp; Services &rarr; Charging Assistant &rarr; Configure)
        to enable automatic control.
      </p>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${ entities.map(e => `
          <div style="display:flex;align-items:center;gap:10px;font-size:12px;">
            <span style="font-size:16px;color:${ e.configured ? '#00d4aa' : '#f44336' };">
              ${ e.configured ? '&#10003;' : '&#10007;' }
            </span>
            <span style="color:${ e.configured ? '#e8eaed' : '#9aa0a8' };min-width:160px;">${e.label}</span>
            <span style="color:#6b7280;font-size:11px;">
              ${ e.configured ? (e.value || '') : '&mdash; not configured (' + e.role + ')' }
            </span>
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
  const histLen    = Array.isArray(state.history) ? state.history.length : null;
  const enabled    = Boolean(state.system_enabled);

  function fmtTimestamp(isoStr) {
    if (!isoStr) return null;
    try { return new Date(isoStr).toLocaleString(); } catch { return isoStr; }
  }

  container.innerHTML = `
    <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0 0 20px;">EV Configuration</h2>

    ${buildAdvisoryCard(state, config)}

    <div class="grid-2" style="align-items:start;">
      <div style="display:flex;flex-direction:column;gap:16px;">

        <div class="card">
          <div class="card-header"><span class="card-title">Vehicle &amp; Integration</span></div>
          <div class="card-body">
            ${infoRow('EV Name', evName)}
            ${infoRow('Battery Capacity', batCap != null ? batCap + ' kWh' : null)}
            ${infoRow('Max Charge Power', maxPower != null ? maxPower + ' kW' : null)}
            ${infoRow('Charger Entity',   config.charger_entity,       { indicator: true })}
            ${infoRow('SoC Sensor',       config.soc_sensor,           { indicator: true })}
            ${infoRow('Car Connected',    config.car_connected_sensor, { indicator: true })}
            ${infoRow('Price Entity',     config.price_entity,         { indicator: true })}
            <p style="font-size:11px;color:#6b7280;margin-top:14px;line-height:1.6;">
              To change these settings, go to
              <strong style="color:#9aa0a8;">Settings &rarr; Devices &amp; Services &rarr; Charging Assistant &rarr; Configure</strong>.
            </p>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><span class="card-title">Smart Charging</span></div>
          <div class="card-body">
            <div class="toggle-row">
              <div>
                <div class="toggle-label">Enable Smart Charging</div>
                <div class="toggle-sublabel">Automatically compute optimal schedule from price forecast</div>
              </div>
              <input type="checkbox" class="toggle" id="smart-charging-toggle" ${ enabled ? 'checked' : '' }>
            </div>
            <p style="font-size:11px;color:#6b7280;margin-top:12px;">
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

      <div class="card">
        <div class="card-header"><span class="card-title">System Info</span></div>
        <div class="card-body">
          ${infoRow('Mode',            state.advisory_mode ? 'Advisory (no charger)' : 'Active (hardware control)', { color: state.advisory_mode ? '#ff9800' : '#00d4aa' })}
          ${infoRow('OCP Status',      (state.ocp_status || '&mdash;').toUpperCase())}
          ${infoRow('Solve Time',      state.solve_time_ms != null ? state.solve_time_ms.toFixed(1) + ' ms' : null)}
          ${infoRow('Horizon',         state.horizon != null ? state.horizon + ' steps' : null)}
          ${infoRow('Update Interval', state.update_interval_s != null ? (state.update_interval_s / 60) + ' min' : null)}
          ${infoRow('Battery',         batCap != null ? batCap + ' kWh' : null)}
          ${infoRow('History Buffer',  histLen != null ? histLen + ' entries' : null)}
          ${infoRow('Car Connected',   state.car_connected ? 'YES' : 'NO')}
          ${infoRow('Force Charging',  state.force_charging ? 'ACTIVE' : 'OFF')}
          ${infoRow('Manual SoC',      state.manual_soc_set ? 'Set (' + Math.round(state.soc) + '%)' : 'Not set (using sensor or default)')}
        </div>
      </div>
    </div>
  `;

  // Smart charging toggle
  const toggle = container.querySelector('#smart-charging-toggle');
  toggle?.addEventListener('change', async () => {
    const nowEnabled = toggle.checked;
    toggle.disabled = true;
    try {
      await conn.setSmartCharging(nowEnabled);
      showToast(`Smart charging ${ nowEnabled ? 'enabled' : 'disabled' }.`);
    } catch (err) {
      showToast('Failed to update smart charging.', 'error');
      toggle.checked = !nowEnabled;
    } finally {
      toggle.disabled = false;
    }
  });

  // Session reset
  const resetBtn = container.querySelector('#btn-reset-session');
  resetBtn?.addEventListener('click', async () => {
    if (!confirm('Reset session energy and cost counters? This cannot be undone.')) return;
    resetBtn.disabled = true; resetBtn.textContent = 'Resetting...';
    try {
      await conn.sendCommand('charging_assistant/reset_session', {});
      showToast('Session reset successfully.');
    } catch (err) {
      showToast('Failed to reset session.', 'error');
    } finally {
      resetBtn.disabled = false; resetBtn.textContent = '⚠ Reset Session';
    }
  });
}
