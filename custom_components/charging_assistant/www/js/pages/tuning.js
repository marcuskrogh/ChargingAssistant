/**
 * tuning.js
 * Controller Tuning page — MPC parameter form + solver status.
 */

// ── Toast ──────────────────────────────────────────────────────────────────

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast toast--${type === 'success' ? 'success' : 'error'}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

// ── Field definitions ──────────────────────────────────────────────────────

const FIELDS = [
  {
    id: 'price_entity',
    label: 'Electricity price entity',
    type: 'text',
    configKey: 'price_entity',
    description: 'Entity ID of the sensor reporting the current electricity spot price (e.g. sensor.nordpool_kwh_se3)',
  },
  {
    id: 'currency',
    label: 'Currency symbol',
    type: 'text',
    configKey: 'currency',
    stateKey: 'currency',
    description: 'Display currency (e.g. kr, €, $). Leave empty to auto-detect from the price entity.',
  },
  {
    id: 'horizon',
    label: 'Horizon (steps)',
    type: 'number', min: 12, max: 168, step: 1,
    configKey: 'horizon',
    stateKey: 'horizon',
    description: 'Number of MPC time steps (1 step = update_interval seconds)',
  },
  {
    id: 'update_interval_min',
    label: 'Update interval (minutes)',
    type: 'number', min: 15, max: 120, step: 1,
    configKey: 'update_interval',
    stateKey: 'update_interval_s',
    toDisplay: v => v != null ? Math.round(v / 60) : '',
    fromDisplay: v => Math.round(parseFloat(v) * 60),
    description: 'How often the MPC controller recalculates the schedule',
  },
  {
    id: 'departure_penalty',
    label: 'Departure penalty (ρ)',
    type: 'number', min: 100, max: 100000, step: 1,
    configKey: 'departure_penalty',
    description: 'Cost weight for missing the departure SoC target (larger = stricter)',
  },
  {
    id: 'price_net_tariff',
    label: 'Price net tariff adder (/kWh)',
    type: 'number', min: -1, max: 2, step: 0.001,
    configKey: 'price_net_tariff',
    description: 'Fixed adder applied to spot price for true grid cost',
  },
  {
    id: 'price_spot_surcharge',
    label: 'Price spot surcharge (/kWh)',
    type: 'number', min: -1, max: 2, step: 0.001,
    configKey: 'price_spot_surcharge',
    description: 'Additional surcharge on top of spot price',
  },
  {
    id: 'target_soc_pct',
    label: 'Target SoC at departure (%)',
    type: 'number', min: 0, max: 100, step: 1,
    configKey: 'target_soc',
    stateKey: 'target_soc_pct',
    description: 'Default SoC target if no one-off departure is set',
  },
  {
    id: 'min_soc_pct',
    label: 'Minimum SoC (%)',
    type: 'number', min: 0, max: 100, step: 1,
    configKey: 'min_soc',
    stateKey: 'min_soc_pct',
    description: 'Battery will never be scheduled below this level',
  },
  {
    id: 'car_max_soc',
    label: 'Car charge limit (%)',
    type: 'number', min: 50, max: 100, step: 1,
    configKey: 'car_max_soc',
    description: 'The maximum charge level set in your car or charger app. The schedule will never plan beyond this value. Set to 100 if you always charge to full.',
  },
  {
    id: 'plot_history_hours',
    label: 'Plot history hours',
    type: 'number', min: 1, max: 72, step: 1,
    configKey: 'plot_history_hours',
    description: 'How many past hours to show in history charts',
  },
  {
    id: 'plot_forecast_hours',
    label: 'Plot forecast hours',
    type: 'number', min: 1, max: 72, step: 1,
    configKey: 'plot_forecast_hours',
    description: 'How many future hours to show in forecast charts',
  },
];

// ── Main render ────────────────────────────────────────────────────────────

export async function renderTuning(container, state, conn) {
  container.innerHTML = `<div class="loading">Loading configuration...</div>`;

  let config = {};
  try {
    config = (await conn.getConfig()) || {};
  } catch (e) {
    console.warn('[tuning] getConfig failed:', e);
  }

  function fieldValue(field) {
    let raw = null;
    if (field.configKey && config[field.configKey] != null) raw = config[field.configKey];
    else if (field.stateKey && state[field.stateKey] != null) raw = state[field.stateKey];
    if (raw == null) return '';
    return field.toDisplay ? field.toDisplay(raw) : raw;
  }

  const fieldsHtml = FIELDS.map(f => `
    <div class="form-group">
      <label class="form-label" for="tuning-${f.id}">${f.label}</label>
      <input
        type="${f.type}" class="form-input" id="tuning-${f.id}"
        ${ f.type !== 'text' && f.min  != null ? `min="${f.min}"` : '' }
        ${ f.type !== 'text' && f.max  != null ? `max="${f.max}"` : '' }
        ${ f.type !== 'text' && f.step != null ? `step="${f.step}"` : '' }
        value="${fieldValue(f)}"
        placeholder="${f.description}"
      >
      ${ f.description
        ? `<small style="font-size:10px;color:#6b7280;">${f.description}</small>`
        : '' }
    </div>
  `).join('');

  const ocpClass = state.ocp_status === 'optimal' ? 'text-accent'
                 : state.ocp_status === 'idle'    ? 'text-dim'
                 : 'text-red';

  container.innerHTML = `
    <h2 style="font-size:16px;font-weight:700;color:#e8eaed;margin:0 0 20px;">Controller Tuning</h2>

    <div class="grid-2" style="align-items:start;">
      <div class="card">
        <div class="card-header">
          <span class="card-title">MPC Parameters</span>
        </div>
        <div class="card-body">
          <form id="tuning-form" autocomplete="off">
            ${fieldsHtml}
            <div style="display:flex;gap:10px;margin-top:8px;flex-wrap:wrap;">
              <button type="submit" class="btn-primary" id="btn-save-tuning">Save Parameters</button>
              <button type="button" class="btn-secondary" id="btn-recalculate">&#8635; Recalculate Now</button>
            </div>
          </form>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px;">
        <div class="card">
          <div class="card-header"><span class="card-title">MPC Status</span></div>
          <div class="card-body">
            <div style="display:flex;flex-direction:column;gap:14px;">
              <div>
                <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">OCP STATUS</div>
                <div class="mono-value--lg ${ocpClass}" style="font-weight:700;">
                  ${ (state.ocp_status || 'unknown').toUpperCase() }
                </div>
              </div>
              <div>
                <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">LAST SOLVE TIME</div>
                <div style="font-family:monospace;font-size:16px;color:#e8eaed;">
                  ${ state.solve_time_ms != null ? state.solve_time_ms.toFixed(1) + ' ms' : '—' }
                </div>
              </div>
              <div>
                <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">SMART CHARGING</div>
                <div class="mono-value ${state.system_enabled ? 'text-accent' : 'text-red'}">
                  ${ state.system_enabled ? 'ENABLED' : 'DISABLED' }
                </div>
              </div>
              <div>
                <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">CURRENT HORIZON</div>
                <div style="font-family:monospace;font-size:16px;color:#e8eaed;">
                  ${ state.horizon != null ? state.horizon + ' steps' : '—' }
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><span class="card-title">Active Values</span></div>
          <div class="card-body">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
              ${ [
                ['Target SoC', state.target_soc_pct != null ? state.target_soc_pct + '%' : '—'],
                ['Min SoC',    state.min_soc_pct    != null ? state.min_soc_pct    + '%' : '—'],
                ['Update Int', state.update_interval_s != null ? (state.update_interval_s/60) + ' min' : '—'],
                ['Horizon',    state.horizon != null ? state.horizon + ' steps' : '—'],
              ].map(([label, val]) => `
                <div>
                  <div style="font-size:10px;color:#6b7280;">${label}</div>
                  <div style="font-family:monospace;font-size:13px;color:#e8eaed;">${val}</div>
                </div>
              `).join('') }
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  // ── Wire events ──────────────────────────────────────────────────────────

  const form = container.querySelector('#tuning-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = container.querySelector('#btn-save-tuning');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

    const updates = {};
    for (const field of FIELDS) {
      const input = container.querySelector(`#tuning-${field.id}`);
      if (!input || input.value === '') continue;
      if (field.type === 'text') {
        updates[field.configKey] = input.value.trim();
        continue;
      }
      const raw = parseFloat(input.value);
      if (isNaN(raw)) continue;
      const val = field.fromDisplay ? field.fromDisplay(input.value) : raw;
      updates[field.configKey] = val;
    }

    try {
      await conn.sendCommand('charging_assistant/update_config', updates);
      showToast('Parameters saved.');
    } catch (err) {
      showToast('Failed to save parameters.', 'error');
      console.error('[tuning] save failed:', err);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Save Parameters'; }
    }
  });

  const recalcBtn = container.querySelector('#btn-recalculate');
  recalcBtn?.addEventListener('click', async () => {
    recalcBtn.disabled = true;
    recalcBtn.textContent = 'Recalculating...';
    try {
      await conn.recalculate();
      showToast('Recalculation triggered.');
    } catch (err) {
      showToast('Failed to trigger recalculation.', 'error');
    } finally {
      recalcBtn.disabled = false;
      recalcBtn.textContent = '↻ Recalculate Now';
    }
  });
}
