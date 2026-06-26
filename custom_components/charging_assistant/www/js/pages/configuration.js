/**
 * configuration.js
 * EV Configuration page — read-only EV info, smart charging toggle,
 * session reset, system info card.
 */

// ── Toast ──────────────────────────────────────────────────────────────────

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

// ── Info row helper ────────────────────────────────────────────────────────

function infoRow(label, value) {
  const display = value != null && value !== '' ? String(value) : '—';
  return `
    <div style="display:flex;align-items:baseline;justify-content:space-between;
                padding:10px 0;border-bottom:1px solid #363b44;">
      <span style="font-size:11px;font-weight:600;letter-spacing:0.06em;
                   text-transform:uppercase;color:#6b7280;">${label}</span>
      <span style="font-family:'JetBrains Mono',monospace;font-size:13px;
                   color:#e8eaed;text-align:right;max-width:60%;word-break:break-all;">${display}</span>
    </div>
  `;
}

// ── Main render ────────────────────────────────────────────────────────────

export async function renderConfiguration(container, state, conn) {
  container.innerHTML = `<div class="loading">Loading configuration...</div>`;

  let config = {};
  try {
    config = (await conn.getConfig()) || {};
  } catch (e) {
    console.warn('[configuration] getConfig failed:', e);
  }

  // Merge: state fields take precedence for live values
  const evName      = state.ev_name     || config.ev_name     || '—';
  const batCap      = state.battery_capacity_kwh  ?? config.battery_capacity_kwh  ?? null;
  const maxPower    = state.max_charge_power_kw    ?? config.max_charge_power_kw    ?? null;
  const histLen     = Array.isArray(state.history) ? state.history.length : null;
  const enabled     = Boolean(state.system_enabled);
  const lastUpdate  = config.last_update || state.last_update || null;
  const version     = config.version || '—';

  // Format last-update timestamp
  function fmtTimestamp(isoStr) {
    if (!isoStr) return '—';
    try {
      return new Date(isoStr).toLocaleString();
    } catch { return isoStr; }
  }

  container.innerHTML = `
    <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0 0 20px;">EV Configuration</h2>

    <div class="grid-2" style="align-items:start;">
      <!-- Left column: EV info + smart charging -->
      <div style="display:flex;flex-direction:column;gap:16px;">

        <!-- Read-only EV info -->
        <div class="card">
          <div class="card-header"><span class="card-title">Vehicle &amp; Integration</span></div>
          <div class="card-body">
            ${infoRow('EV Name',          evName)}
            ${infoRow('Battery Capacity', batCap    != null ? batCap    + ' kWh' : null)}
            ${infoRow('Max Charge Power', maxPower  != null ? maxPower  + ' kW'  : null)}
            ${infoRow('Charger Entity',   config.charger_entity)}
            ${infoRow('SoC Sensor',       config.soc_sensor)}
            ${infoRow('Car Connected',    config.car_connected_sensor)}
            ${infoRow('Price Entity',     config.price_entity)}
            <p style="font-size:11px;color:#6b7280;margin-top:14px;line-height:1.6;">
              To change these settings, go to
              <strong style="color:#9aa0a8;">Settings &rarr; Devices &amp; Services &rarr;
              Charging Assistant &rarr; Configure</strong>.
            </p>
          </div>
        </div>

        <!-- Smart charging toggle -->
        <div class="card">
          <div class="card-header"><span class="card-title">Smart Charging</span></div>
          <div class="card-body">
            <div class="toggle-row">
              <div>
                <div class="toggle-label">Enable Smart Charging</div>
                <div class="toggle-sublabel">Automatically schedule charging based on price forecast</div>
              </div>
              <input type="checkbox" class="toggle" id="smart-charging-toggle"
                     ${ enabled ? 'checked' : '' }>
            </div>
            <p style="font-size:11px;color:#6b7280;margin-top:12px;">
              Current status:
              <strong style="color:${ enabled ? '#00d4aa' : '#f44336' };">
                ${ enabled ? 'ENABLED' : 'DISABLED' }
              </strong>
            </p>
          </div>
        </div>

        <!-- Session reset -->
        <div class="card">
          <div class="card-header"><span class="card-title">Session</span></div>
          <div class="card-body">
            <p style="font-size:12px;color:#9aa0a8;margin-bottom:14px;">
              Resets the session energy and cost counters.
              Use when you want to start tracking a new charging session manually.
            </p>
            <button class="btn-danger" id="btn-reset-session">&#9888; Reset Session</button>
          </div>
        </div>
      </div>

      <!-- Right column: System info -->
      <div class="card">
        <div class="card-header"><span class="card-title">System Info</span></div>
        <div class="card-body">
          ${infoRow('Integration Version', version)}
          ${infoRow('OCP Status',    (state.ocp_status || '—').toUpperCase())}
          ${infoRow('Solve Time',    state.solve_time_ms != null ? state.solve_time_ms.toFixed(1) + ' ms' : null)}
          ${infoRow('Horizon',       state.horizon != null ? state.horizon + ' steps' : null)}
          ${infoRow('Update Interval', state.update_interval_s != null ? (state.update_interval_s / 60) + ' min' : null)}
          ${infoRow('Battery Capacity', batCap != null ? batCap + ' kWh' : null)}
          ${infoRow('History Buffer', histLen != null ? histLen + ' entries' : null)}
          ${infoRow('Last Update',   fmtTimestamp(lastUpdate))}
          ${infoRow('Car Connected', state.car_connected ? 'YES' : 'NO')}
          ${infoRow('Force Charging', state.force_charging ? 'ACTIVE' : 'OFF')}
        </div>
      </div>
    </div>
  `;

  // ── Wire events ──────────────────────────────────────────────────────────

  // Smart charging toggle
  const toggle = container.querySelector('#smart-charging-toggle');
  toggle?.addEventListener('change', async () => {
    const nowEnabled = toggle.checked;
    toggle.disabled  = true;
    try {
      await conn.setSmartCharging(nowEnabled);
      showToast(`Smart charging ${ nowEnabled ? 'enabled' : 'disabled' }.`);
      // Refresh state label without full re-render
      const statusEl = container.querySelector('[data-sc-status]');
      if (statusEl) statusEl.textContent = nowEnabled ? 'ENABLED' : 'DISABLED';
    } catch (err) {
      showToast('Failed to update smart charging.', 'error');
      toggle.checked = !nowEnabled;  // revert
    } finally {
      toggle.disabled = false;
    }
  });

  // Session reset
  const resetBtn = container.querySelector('#btn-reset-session');
  resetBtn?.addEventListener('click', async () => {
    if (!confirm('Reset session energy and cost counters? This cannot be undone.')) return;
    resetBtn.disabled = true;
    resetBtn.textContent = 'Resetting...';
    try {
      await conn.sendCommand('charging_assistant/reset_session', {});
      showToast('Session reset successfully.');
    } catch (err) {
      showToast('Failed to reset session.', 'error');
    } finally {
      resetBtn.disabled = false;
      resetBtn.textContent = '⚠ Reset Session';
    }
  });
}
