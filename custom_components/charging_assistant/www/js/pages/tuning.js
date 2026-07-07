/**
 * tuning.js
 * Controller Tuning page — MPC parameter form, solver status, and an
 * "effect on the charging plan" view (WP-E).
 *
 * The effect view renders the plan the *current* controller parameters produce
 * (price plan + SoC trajectory, rendered by the shared buildUnifiedTimeline so
 * it is identical to the Overview's Charging Plan card), plus plan KPIs and
 * the central modelling inputs that shape it.
 * The cause→effect loop is: change a param → Save → Recalculate → the charts
 * and KPIs below re-render from freshly fetched state. No backend preview
 * command is used (recalculate-then-render keeps the backend untouched).
 */

import { formatPrice, formatEnergy, currencySymbol, showToast } from '../utils.js';
import { buildUnifiedTimeline, computePlanKpis, createResponsiveTimeline } from '../chart-helpers.js';
import { setPanelHash } from '../panel-hash.js';
import { withPreservedScroll } from '../scroll-preserve.js';

// ── Field definitions ──────────────────────────────────────────────────────

// Controller / MPC parameters only. System, sensor, economic, SoC-target and
// plot fields are configured on the Configuration page (mirrors Heating's split).

const FIELDS = [
  {
    id: 'horizon',
    label: 'Horizon (steps)',
    type: 'number', min: 1, step: 1,
    configKey: 'horizon',
    stateKey: 'horizon',
    description: 'Number of MPC time steps (1 step = update_interval seconds)',
  },
  {
    id: 'update_interval_min',
    label: 'Update interval (minutes)',
    type: 'number', min: 1, step: 1,
    configKey: 'update_interval',
    stateKey: 'update_interval_s',
    toDisplay: v => v != null ? Math.round(v / 60) : '',
    fromDisplay: v => Math.round(parseFloat(v) * 60),
    description: 'How often the MPC controller recalculates the schedule',
  },
  {
    id: 'departure_penalty',
    label: 'Departure penalty (ρ)',
    type: 'number', min: 0, step: 1,
    configKey: 'departure_penalty',
    description: 'Cost weight for missing the departure SoC target (larger = stricter)',
  },
  {
    id: 'time_penalty',
    label: 'Time penalty (ε)',
    type: 'number', min: 0, step: 0.00001,
    configKey: 'time_penalty',
    description: 'Tiny extra cost per hour of delay; breaks price ties so charging is planned early and in one block (0 = off)',
  },
  {
    id: 'grid_limit',
    label: 'Grid import limit (kW)',
    type: 'number', min: 0, step: 0.1,
    configKey: 'grid_limit',
    description: 'Maximum grid import the schedule may draw (0 = unlimited)',
  },
];

// ── Effect view: plan charts ────────────────────────────────────────────────

const TUNING_TIMELINE_EMPTY = 'No forecast data yet. Save parameters, then Recalculate to compute a plan.';

function buildEffectPanel(state) {
  return `
    <div class="card" style="margin-top:16px;">
      <div class="card-header">
        <span class="card-title">Effect on charging plan</span>
        <span style="font-size:11px;color:#6b7280;">Plan produced by the current parameters</span>
      </div>
      <div class="card-body">
        <p style="font-size:11px;color:#9aa0a8;margin:0 0 12px;">
          Save parameters, then Recalculate to see the effect on the plan below.
        </p>
        <div id="tuning-effect-charts"></div>
      </div>
    </div>
  `;
}

// ── Model-effects view (analogue of Heating's System Identification) ─────────

function buildModelEffectsPanel(state, config) {
  const currency = currencySymbol(state);
  const cfg = config || {};

  // Central modelling inputs (read from config; fall back to state where exposed).
  const batteryCapacity = cfg.battery_capacity ?? state.battery_capacity_kwh ?? null;
  const maxChargePower  = cfg.max_charge_power ?? state.max_charge_power_kw ?? null;
  const minChargePower  = cfg.min_charge_power ?? null;
  const chargeEfficiency = cfg.charge_efficiency ?? null;
  const gridLimit       = cfg.grid_limit ?? null;
  const chargerType     = cfg.charger_type ?? null;

  const inputs = [
    ['Battery capacity', batteryCapacity != null ? `${batteryCapacity} kWh` : null],
    ['Charge efficiency', chargeEfficiency != null ? `${Math.round(chargeEfficiency * (chargeEfficiency <= 1 ? 100 : 1))}%` : null],
    ['Charger type', chargerType != null ? String(chargerType) : null],
    ['Max charge power', maxChargePower != null ? `${maxChargePower} kW` : null],
    ['Min charge power', minChargePower != null ? `${minChargePower} kW` : null],
    ['Grid import limit', gridLimit != null ? (Number(gridLimit) > 0 ? `${gridLimit} kW` : 'Unlimited') : null],
  ].filter(([, v]) => v != null);

  // Plan KPIs that result from those modelling decisions.
  const kpis = computePlanKpis(state);
  const fmtTime = ms => {
    if (ms == null) return null;
    const d = new Date(ms);
    if (isNaN(d)) return null;
    const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    const today = new Date().toDateString() === d.toDateString();
    return today ? time : `${time} ${d.toLocaleDateString(undefined, { weekday: 'short' })}`;
  };

  const kpiCards = [
    ['Planned energy added', kpis.plannedEnergyKwh != null ? formatEnergy(kpis.plannedEnergyKwh) : null],
    ['Estimated cost', kpis.estimatedCost != null ? formatPrice(kpis.estimatedCost, currency) : null],
    ['Target reached', fmtTime(kpis.targetReachedMs)],
    ['Final SoC', kpis.finalSocPct != null ? `${Math.round(kpis.finalSocPct)}%` : null],
  ].filter(([, v]) => v != null);

  const inputsHtml = inputs.length
    ? inputs.map(([label, val]) => `
        <div>
          <div style="font-size:10px;color:#6b7280;letter-spacing:0.04em;">${label}</div>
          <div style="font-family:monospace;font-size:13px;color:#e8eaed;">${val}</div>
        </div>`).join('')
    : '<p style="font-size:12px;color:#6b7280;margin:0;">No modelling inputs available.</p>';

  const kpiHtml = kpiCards.length
    ? kpiCards.map(([label, val]) => `
        <div>
          <div style="font-size:10px;color:#6b7280;letter-spacing:0.04em;">${label}</div>
          <div style="font-family:monospace;font-size:13px;color:#4fc3f7;">${val}</div>
        </div>`).join('')
    : '<p style="font-size:12px;color:#6b7280;margin:0;">Recalculate to compute plan KPIs.</p>';

  return `
    <div class="card" style="margin-top:16px;">
      <div class="card-header">
        <span class="card-title">Model effects</span>
        <span style="font-size:11px;color:#6b7280;">How modelling decisions shape the plan</span>
      </div>
      <div class="card-body">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;">
          <div>
            <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:8px;">MODELLING INPUTS</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">${inputsHtml}</div>
          </div>
          <div>
            <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:8px;">RESULTING PLAN</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;" id="tuning-model-kpis">${kpiHtml}</div>
          </div>
        </div>
        <p style="font-size:11px;color:#9aa0a8;margin:14px 0 0;">
          Adjust these on the
          <a href="#configuration" id="link-to-configuration" style="color:#4fc3f7;text-decoration:none;">Configuration page</a>;
          recalculate to see the effect.
        </p>
      </div>
    </div>
  `;
}

// ── Status / active-values panels (state-derived, no form inputs) ──────────
// Kept separate from the parameter form so a background state refresh (poll,
// hass property update, recalc) can patch these without touching — and
// discarding — whatever the user is currently typing into the form.

const OCP_STATUS_LABELS = {
  optimal: 'Optimal',
  feasible: 'Feasible',
  infeasible: 'Infeasible',
  idle: 'Idle',
  none: 'None',
  unknown: 'Unknown',
  no_price_data: 'No price data',
  fallback_greedy: 'Fallback (greedy)',
  unbounded: 'Unbounded',
  error: 'Error',
};

function formatOcpStatus(raw) {
  if (raw == null || raw === '') return OCP_STATUS_LABELS.unknown;
  const key = String(raw).toLowerCase();
  if (OCP_STATUS_LABELS[key]) return OCP_STATUS_LABELS[key];
  if (/^\d+$/.test(key)) {
    const numeric = { 0: 'none', 1: 'infeasible', 2: 'feasible' };
    const mapped = numeric[Number(key)];
    if (mapped) return OCP_STATUS_LABELS[mapped];
  }
  return key.replace(/_/g, ' ');
}

function buildStatusHtml(state) {
  const ocpKey = String(state.ocp_status || 'unknown').toLowerCase();
  const ocpClass = ocpKey === 'optimal' || ocpKey === 'feasible' ? 'text-accent'
                 : ocpKey === 'idle' || ocpKey === 'none' ? 'text-dim'
                 : 'text-red';
  const ocpLabel = formatOcpStatus(state.ocp_status);
  return `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div>
        <div style="font-size:10px;color:#6b7280;letter-spacing:0.06em;margin-bottom:4px;">OCP STATUS</div>
        <div class="mono-value--lg ${ocpClass}" style="font-weight:700;">
          ${ ocpLabel.toUpperCase() }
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
  `;
}

function buildActiveValuesHtml(state) {
  return `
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
  `;
}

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
          <div class="card-body" id="tuning-status-section">${buildStatusHtml(state)}</div>
        </div>

        <div class="card">
          <div class="card-header"><span class="card-title">Active Values</span></div>
          <div class="card-body" id="tuning-active-values-section">${buildActiveValuesHtml(state)}</div>
        </div>
      </div>
    </div>

    <div id="tuning-effect-section">
      ${buildEffectPanel(state)}
      <div id="tuning-model-effects-slot">${buildModelEffectsPanel(state, config)}</div>
    </div>
  `;

  let effectChartCtrl = null;

  function wireEffectCharts(currentState) {
    const host = container.querySelector('#tuning-effect-charts');
    if (!host) {
      effectChartCtrl?.disconnect();
      effectChartCtrl = null;
      return;
    }

    const builder = (chartW) => buildUnifiedTimeline(currentState, null, null, {
      idPrefix: 'tn',
      chartW,
      emptyMessage: TUNING_TIMELINE_EMPTY,
    });

    if (effectChartCtrl && effectChartCtrl._host === host) {
      effectChartCtrl.setBuilder(builder);
      effectChartCtrl.repaint();
      return;
    }

    effectChartCtrl?.disconnect();
    effectChartCtrl = createResponsiveTimeline(host, builder);
    effectChartCtrl._host = host;
  }

  // ── Re-render effect view from a fresh state (after recalculate) ──────────
  function rerenderEffect(newState) {
    state = newState;
    withPreservedScroll(container, () => {
      const modelSlot = container.querySelector('#tuning-model-effects-slot');
      if (modelSlot) {
        modelSlot.innerHTML = buildModelEffectsPanel(state, config);
      }
      wireConfigLink();
      wireEffectCharts(state);
    });
  }

  // ── Patch state-derived read-only panels without touching the form ────────
  // Called on background state refreshes (poll / hass updates) so live status
  // stays current while leaving in-progress form edits alone — previously the
  // whole page was torn down and rebuilt on every refresh, which reset
  // whatever the user was typing and produced a visible "jitter".
  function updateReadOnlyPanels(newState) {
    const statusSection = container.querySelector('#tuning-status-section');
    if (statusSection) statusSection.innerHTML = buildStatusHtml(newState);

    const activeValuesSection = container.querySelector('#tuning-active-values-section');
    if (activeValuesSection) activeValuesSection.innerHTML = buildActiveValuesHtml(newState);

    withPreservedScroll(container, () => {
      const modelSlot = container.querySelector('#tuning-model-effects-slot');
      if (modelSlot) modelSlot.innerHTML = buildModelEffectsPanel(newState, config);
      wireEffectCharts(newState);
    });
  }

  function wireConfigLink() {
    const link = container.querySelector('#link-to-configuration');
    link?.addEventListener('click', (e) => {
      e.preventDefault();
      setPanelHash('#configuration');
    });
  }

  // ── Wire events ──────────────────────────────────────────────────────────

  wireConfigLink();
  wireEffectCharts(state);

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
      await conn.updateConfig(updates);
      // Reflect saved values locally so the effect/model panels stay in sync.
      config = { ...config, ...updates };
      showToast('Parameters saved. Recalculate to see the effect on the plan below.');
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
      // Re-fetch state and re-render the effect charts so the user immediately
      // sees the new plan produced by the current parameters.
      let newState = state;
      try {
        const fetched = await conn.getState();
        if (fetched) newState = fetched;
      } catch (e) {
        console.warn('[tuning] getState after recalculate failed:', e);
      }
      rerenderEffect(newState);
      showToast('Recalculated. Plan updated below.');
    } catch (err) {
      showToast('Failed to trigger recalculation.', 'error');
    } finally {
      recalcBtn.disabled = false;
      recalcBtn.textContent = '↻ Recalculate Now';
    }
  });

  return {
    update: updateReadOnlyPanels,
    destroy() {
      effectChartCtrl?.disconnect();
      effectChartCtrl = null;
    },
  };
}
