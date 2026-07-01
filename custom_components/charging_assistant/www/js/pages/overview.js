/**
 * overview.js — EV smart-charging Overview page.
 *
 * Layout: compact system-status bar (Tier 0), hero answer block (Tier 1),
 * unified history→NOW→forecast timeline (Tier 2), plan summary (Tier 3), and
 * departure/session grid (Tier 4). Single render-then-wire entry point:
 * renderOverview().
 */

import { formatPrice, formatTime, priceCurrencyLabel, currencySymbol, todayDateStr, forecastAnchorMs } from '../utils.js';
import { computeKpis } from '../kpi-engine.js';
import {
  computePlanKpis,
  computeDailySavings,
  buildUnifiedTimeline,
  buildTimelineLegend,
  cheapestWindowStartMs,
} from '../chart-helpers.js';

// ── Toast ──────────────────────────────────────────────────────────────────

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast toast--${type === 'success' ? 'success' : 'error'}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

// ── Banners (Tier 0 — one strip only) ──────────────────────────────────────

function buildBanners(state) {
  if (state.advisory_mode) return buildAdvisoryBanner(state);
  if (!state.has_price_entity) {
    return `
      <div class="banner-advisory">
        <span class="banner-advisory__icon">&#9888;</span>
        <div class="banner-advisory__body">
          <strong class="banner-advisory__title">No electricity price entity</strong>
          Configure a price entity in Tuning to enable smart, price-aware charging.
        </div>
      </div>`;
  }
  return '';
}

// ── Advisory mode banner (compact, 2-line) ─────────────────────────────────

function buildAdvisoryBanner(state) {
  if (!state.advisory_mode) return '';
  const missingItems = [];
  if (!state.has_charger_entity)        missingItems.push('charger entity');
  if (!state.has_soc_sensor)            missingItems.push('SoC sensor');
  if (!state.has_car_connected_sensor)  missingItems.push('car connected sensor');
  const missingStr = missingItems.length ? ` Missing: ${missingItems.join(', ')}.` : '';
  return `
    <div class="banner-advisory">
      <span class="banner-advisory__icon">&#9889;</span>
      <div class="banner-advisory__body">
        <strong class="banner-advisory__title">Advisory mode</strong>${missingStr}
        Follow the charging schedule below.
        ${ !state.has_soc_sensor ? ' Set your current battery level in the card below.' : '' }
      </div>
    </div>
  `;
}

// ── Manual SoC input (shown when no SoC sensor configured) ─────────────────

function buildManualSocCard(state) {
  if (state.has_soc_sensor) return '';
  const currentSoc = Math.round(state.soc ?? 50);
  return `
    <div class="card card--manual-soc">
      <div class="card-header">
        <span class="card-title">Battery Level</span>
        <span class="manual-input-badge">MANUAL INPUT</span>
      </div>
      <div class="card-body">
        <p class="form-hint" style="margin-bottom:14px;">
          No SoC sensor is configured. Enter your car's current battery level so the
          schedule is computed from the right starting point.
        </p>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <input type="range" id="soc-slider" min="0" max="100" step="1"
                 value="${currentSoc}"
                 style="width:160px;accent-color:var(--accent);cursor:pointer;">
          <input type="number" id="soc-number-input" class="form-input"
                 min="0" max="100" step="1" value="${currentSoc}"
                 style="width:70px;">
          <span class="text-dim" style="font-size:13px;">%</span>
          <button class="btn-primary btn-sm" id="btn-set-soc">Update Schedule</button>
        </div>
        <p class="form-hint" style="margin-top:10px;">
          Using: <strong style="color:var(--text-primary);">${currentSoc}%</strong>
          &nbsp;&middot;&nbsp;
          ${ state.manual_soc_set ? 'Manually set' : 'Default value' }
        </p>
      </div>
    </div>
  `;
}

// ── Plan summary (Tier 3 — concise next window + totals) ───────────────────

function buildPlanSummary(state, plan) {
  const currency = currencySymbol(state);
  const curLabel = priceCurrencyLabel(currency);
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const dtSeconds = state.update_interval_s || 1800;
  const anchorMs = forecastAnchorMs(state);
  const now = new Date();

  // Block detection — first contiguous charging window (ported once).
  const blocks = [];
  let inBlock = false, blockStart = 0;
  for (let i = 0; i <= powerForecast.length; i++) {
    const charging = i < powerForecast.length && Number(powerForecast[i]) > 0.01;
    if (charging && !inBlock) { inBlock = true; blockStart = i; }
    else if (!charging && inBlock) {
      inBlock = false;
      const startTime = new Date(anchorMs + blockStart * dtSeconds * 1000);
      const endTime   = new Date(anchorMs + i * dtSeconds * 1000);
      const bPrices   = priceForecast.slice(blockStart, i).map(Number).filter(v => !isNaN(v));
      const bPowers   = powerForecast.slice(blockStart, i).map(Number).filter(v => !isNaN(v));
      const avgPrice  = bPrices.length ? bPrices.reduce((a, b) => a + b, 0) / bPrices.length : null;
      const energyKwh = bPowers.reduce((a, p) => a + p * dtSeconds / 3600, 0);
      blocks.push({ startTime, endTime, avgPrice, energyKwh });
    }
  }

  const isToday = d => d.toDateString() === now.toDateString();
  const isTomorrow = d => {
    const t = new Date(now); t.setDate(t.getDate() + 1);
    return d.toDateString() === t.toDateString();
  };
  const fmtTime = d => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  const fmtDay  = d => isToday(d) ? 'Today' : isTomorrow(d) ? 'Tomorrow'
    : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  const navLink = `<a class="toggle-link" href="#price-forecast">View full price forecast &rarr;</a>`;
  const countLabel = `<span class="text-dim">${blocks.length} window${ blocks.length !== 1 ? 's' : '' }</span>`;

  // ── Empty states (still emit a .charge-window shell + currency) ─────────
  if (powerForecast.length === 0) {
    return `
      <div class="card ov-plan-summary" style="margin-bottom:16px;">
        <div class="card-header"><span class="card-title">Charging plan</span></div>
        <div class="card-body">
          <div class="charge-window ov-plan-empty">
            <div class="charge-window__time">No forecast yet</div>
            <div class="charge-window__price">&mdash; ${curLabel}/kWh</div>
          </div>
          <p class="form-hint">Waiting for next update cycle.</p>
          ${navLink}
        </div>
      </div>`;
  }

  if (blocks.length === 0) {
    return `
      <div class="card ov-plan-summary" style="margin-bottom:16px;">
        <div class="card-header"><span class="card-title">Charging plan</span></div>
        <div class="card-body">
          <div class="charge-window ov-plan-empty">
            <div class="charge-window__time">No charging planned</div>
            <div class="charge-window__price">&mdash; ${curLabel}/kWh</div>
          </div>
          <p class="form-hint">Battery at target, or prices uniformly high.</p>
          ${navLink}
        </div>
      </div>`;
  }

  const b = blocks[0];
  const plannedKwh = plan && plan.plannedEnergyKwh != null ? plan.plannedEnergyKwh : null;
  const estCost    = plan && plan.estimatedCost != null ? plan.estimatedCost : null;
  const totals = `
    <div class="ov-plan-totals">
      <span>Planned ${plannedKwh != null ? plannedKwh.toFixed(1) : '0.0'} kWh</span>
      <span>&asymp; ${estCost != null ? estCost.toFixed(2) : '—'} ${curLabel}</span>
    </div>`;

  return `
    <div class="card ov-plan-summary" style="margin-bottom:16px;">
      <div class="card-header">
        <span class="card-title">Charging plan</span>
        ${countLabel}
      </div>
      <div class="card-body">
        <div class="charge-window">
          <div style="flex:1">
            <div class="charge-window__day">${fmtDay(b.startTime)}</div>
            <div class="charge-window__time">${fmtTime(b.startTime)} &ndash; ${fmtTime(b.endTime)}</div>
          </div>
          <div class="charge-window__energy">~${b.energyKwh.toFixed(1)} kWh</div>
          <div class="charge-window__price">${b.avgPrice != null ? formatPrice(b.avgPrice, currency) : '&mdash;'}</div>
        </div>
        ${totals}
        ${navLink}
      </div>
    </div>
  `;
}

// ── System status bar (animated connection & activity indicators) ───────────

function computeStatusBarModel(state, kpis) {
  const pluggedIn     = kpis.pluggedIn;
  const carReachable  = kpis.carReachable;
  const advisory      = Boolean(state.advisory_mode);
  const isCharging    = kpis.isCharging;
  const forceCharging = kpis.forceCharging;
  const systemEnabled = kpis.systemEnabled;

  let barTone = 'neutral';
  if (isCharging || forceCharging) barTone = 'charging';
  else if (advisory || !pluggedIn) barTone = 'warn';
  else if (pluggedIn && systemEnabled && carReachable) barTone = 'live';

  const indicators = [
    {
      key: 'plug',
      label: pluggedIn ? 'Plugged in' : 'Unplugged',
      detail: pluggedIn ? 'Cable connected' : 'Connect to charge',
      tone: pluggedIn ? 'ok' : 'warn',
    },
    {
      key: 'location',
      label: pluggedIn ? 'At charger' : 'Away',
      detail: pluggedIn ? 'Home charger' : 'Not at charger',
      tone: pluggedIn ? 'ok' : 'neutral',
    },
    {
      key: 'car',
      label: carReachable ? 'Car online' : 'Car offline',
      detail: carReachable ? 'Telemetry active' : 'No car signal',
      tone: carReachable ? 'ok' : 'neutral',
    },
  ];

  let activity;
  if (forceCharging) {
    activity = { label: 'Force charging', detail: 'Override active', tone: 'charging' };
  } else if (isCharging) {
    const pwr = kpis.chargingPower != null ? `${kpis.chargingPower.toFixed(1)} kW` : 'Active';
    activity = { label: 'Charging', detail: pwr, tone: 'charging' };
  } else if (advisory) {
    activity = { label: 'Advisory', detail: 'Plan only', tone: 'warn' };
  } else if (!pluggedIn) {
    activity = { label: 'Standby', detail: 'Awaiting plug-in', tone: 'neutral' };
  } else if (!systemEnabled) {
    activity = { label: 'Manual', detail: 'Not optimizing', tone: 'neutral' };
  } else {
    activity = { label: 'Smart idle', detail: 'Waiting for window', tone: 'live' };
  }
  indicators.push({ key: 'activity', ...activity });

  return { barTone, indicators };
}

const STATUS_BAR_TONES = ['neutral', 'live', 'charging', 'warn'];
const STATUS_INDICATOR_TONES = ['ok', 'warn', 'neutral', 'live', 'charging'];

function buildStatusIndicatorHtml(ind, index) {
  return `
    <div class="ov-status-indicator ov-status-indicator--${ind.tone} ov-status-indicator--${ind.key}"
         data-tone="${ind.tone}" style="--chip-i: ${index}">
      <span class="ov-status-indicator__beacon" aria-hidden="true">
        <span class="ov-status-indicator__dot"></span>
        <span class="ov-status-indicator__ring"></span>
      </span>
      <span class="ov-status-indicator__body">
        <span class="ov-status-indicator__label">${ind.label}</span>
        <span class="ov-status-indicator__detail">${ind.detail}</span>
      </span>
    </div>`;
}

function buildSystemStatusCardHtml(model, { enter = false } = {}) {
  const modifiers = [
    `ov-status-bar--${model.barTone}`,
    enter ? 'ov-status-bar--enter' : 'ov-status-bar--settled',
  ].join(' ');

  return `
    <div class="ov-status-bar ${modifiers}" role="status" aria-label="System status">
      <div class="ov-status-bar__indicators">
        ${model.indicators.map(buildStatusIndicatorHtml).join('')}
      </div>
      <div class="ov-status-bar__sweep" aria-hidden="true">
        <span class="ov-status-bar__sweep-line"></span>
      </div>
    </div>`;
}

function patchSystemStatusBar(barEl, model) {
  if (!barEl) return;

  STATUS_BAR_TONES.forEach((tone) => barEl.classList.remove(`ov-status-bar--${tone}`));
  barEl.classList.add(`ov-status-bar--${model.barTone}`);

  for (const ind of model.indicators) {
    const el = barEl.querySelector(`.ov-status-indicator--${ind.key}`);
    if (!el) continue;

    if (el.dataset.tone !== ind.tone) {
      STATUS_INDICATOR_TONES.forEach((tone) => el.classList.remove(`ov-status-indicator--${tone}`));
      el.classList.add(`ov-status-indicator--${ind.tone}`);
      el.dataset.tone = ind.tone;
    }

    const labelEl = el.querySelector('.ov-status-indicator__label');
    const detailEl = el.querySelector('.ov-status-indicator__detail');
    if (labelEl && labelEl.textContent !== ind.label) labelEl.textContent = ind.label;
    if (detailEl && detailEl.textContent !== ind.detail) detailEl.textContent = ind.detail;
  }
}

function settleStatusBarEnter(barEl) {
  if (!barEl || !barEl.classList.contains('ov-status-bar--enter')) return;

  const finish = () => {
    barEl.classList.remove('ov-status-bar--enter');
    barEl.classList.add('ov-status-bar--settled');
  };

  const indicators = barEl.querySelectorAll('.ov-status-indicator');
  const last = indicators[indicators.length - 1];
  if (last) {
    last.addEventListener('animationend', finish, { once: true });
  }
  window.setTimeout(finish, 900);
}

function isOccurrenceSkipped(scheduleId, dateStr, state) {
  const skips = Array.isArray(state.schedule_skips) ? state.schedule_skips : [];
  return skips.some(s => s.schedule_id === scheduleId && s.date === dateStr);
}

function scheduleLabel(state, scheduleId) {
  const sched = (state.schedules || []).find(
    s => (s.id || s.schedule_id) === scheduleId,
  );
  return sched?.name || '';
}

function todayOccurrences(state) {
  const today = todayDateStr();
  const all = Array.isArray(state.today_schedule_occurrences)
    ? state.today_schedule_occurrences
    : [];
  return all.filter(o => (o.date || today) === today);
}

function formatOccurrenceDetail(occ) {
  if (occ.type === 'away') {
    const start = occ.away_start || '—';
    const end = occ.away_end || '—';
    return `${start} – ${end}`;
  }
  const time = occ.time || '—';
  const target = Math.round(occ.target_soc ?? 80);
  return `${time} → ${target}%`;
}

function overviewScheduleSummary(sched) {
  if (sched.type === 'away') {
    const start = sched.away_start || '';
    const end = sched.away_end || '';
    const days = Array.isArray(sched.days) && sched.days.length > 0
      ? `${sched.days.length}d/wk`
      : '';
    const parts = ['Away'];
    if (start && end) parts.push(`${start}–${end}`);
    if (days) parts.push(days);
    return parts.join(' · ');
  }
  const time = sched.time || '';
  const soc = sched.target_soc != null ? `${Math.round(sched.target_soc)}%` : '';
  const parts = ['Departure'];
  if (time) parts.push(time);
  if (soc) parts.push(`→ ${soc}`);
  return parts.join(' · ');
}

function buildTodayScheduleCard(state) {
  const today = todayDateStr();
  const occurrences = todayOccurrences(state);

  if (occurrences.length === 0) {
    const allSchedules = Array.isArray(state.schedules) ? state.schedules : [];
    const enabled = allSchedules.filter(s => s.enabled !== false);
    if (enabled.length === 0) {
      return `
        <div class="card ov-today-schedule" style="margin-bottom:16px;">
          <div class="card-header"><span class="card-title">Today&rsquo;s schedule</span></div>
          <div class="card-body">
            <p class="ov-today-empty">No departures or away windows scheduled for today.</p>
          </div>
        </div>`;
    }
    const summaryItems = enabled.map(s => {
      const typeLabel = s.type === 'away' ? 'Away' : 'Departure';
      const name = s.name ? `<span class="ov-today-item__name">${s.name}</span>` : '';
      return `
        <div class="ov-today-item">
          <div class="ov-today-item__main">
            <span class="ov-today-item__type">${typeLabel}</span>
            ${name}
            <span class="ov-today-item__detail">${overviewScheduleSummary(s)}</span>
          </div>
          <div class="ov-today-item__actions">
            <a class="btn-secondary btn-sm" href="#schedule/edit/${s.id || ''}">Edit</a>
          </div>
        </div>`;
    }).join('');
    return `
      <div class="card ov-today-schedule" style="margin-bottom:16px;">
        <div class="card-header"><span class="card-title">Schedules</span></div>
        <div class="card-body">
          <div class="ov-today-list">${summaryItems}</div>
        </div>
      </div>`;
  }

  const items = occurrences.map(occ => {
    const scheduleId = occ.schedule_id || '';
    const skipped = isOccurrenceSkipped(scheduleId, today, state);
    const typeLabel = occ.type === 'away' ? 'Away' : 'Departure';
    const name = scheduleLabel(state, scheduleId);
    const nameHtml = name
      ? `<span class="ov-today-item__name">${name}</span>`
      : '';
    const skippedBadge = skipped
      ? '<span class="ov-today-item__badge">Skipped</span>'
      : '';
    const itemClass = skipped ? ' ov-today-item--skipped' : '';

    return `
      <div class="ov-today-item${itemClass}" data-schedule-id="${scheduleId}">
        <div class="ov-today-item__main">
          <span class="ov-today-item__type">${typeLabel}</span>
          ${nameHtml}
          <span class="ov-today-item__detail">${formatOccurrenceDetail(occ)}</span>
          ${skippedBadge}
        </div>
        <div class="ov-today-item__actions">
          <button type="button"
                  class="btn-secondary btn-sm ov-today-skip-btn"
                  data-schedule-id="${scheduleId}"
                  data-date="${today}"
                  data-skipped="${skipped ? 'true' : 'false'}">
            ${skipped ? 'Resume today' : 'Skip today'}
          </button>
          <a class="btn-secondary btn-sm"
             href="#schedule/edit/${scheduleId}">Edit</a>
        </div>
      </div>`;
  }).join('');

  return `
    <div class="card ov-today-schedule" style="margin-bottom:16px;">
      <div class="card-header"><span class="card-title">Today&rsquo;s schedule</span></div>
      <div class="card-body">
        <div class="ov-today-list">${items}</div>
      </div>
    </div>`;
}

// ── Departure inline card (WP2 — always-visible with inline edit) ──────────

function buildDepartureInline(state, plan = null) {
  const depTime    = state.departure_time || null;
  const targetSoc  = state.target_soc_pct ?? 80;
  const carMaxSoc  = state.car_max_soc_pct ?? 100;

  function toLocalInput(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (isNaN(d)) return '';
      const pad = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch { return ''; }
  }

  function timeRemaining(isoStr) {
    if (!isoStr) return null;
    const ms = new Date(isoStr).getTime() - Date.now();
    if (ms <= 0) return 'Departure passed';
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
    return h > 0 ? `in ${h}h ${m}m` : `in ${m}m`;
  }

  function shortDepTime(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (isNaN(d)) return '';
      const time = d.toLocaleTimeString(undefined, { hour:'2-digit', minute:'2-digit', hour12:false });
      const day  = d.toLocaleDateString(undefined, { weekday:'short' });
      return `${time} ${day}`;
    } catch { return ''; }
  }

  const remaining = timeRemaining(depTime);
  const shortTime = shortDepTime(depTime);

  // Early warning: plan finishes after departure.
  let lateWarning = '';
  if (depTime && plan && plan.targetReachedMs != null) {
    const depMs = new Date(depTime).getTime();
    if (!isNaN(depMs) && plan.targetReachedMs > depMs) {
      lateWarning = `<div class="text-amber form-hint">Plan finishes after departure</div>`;
    }
  }

  const depDisplay = depTime
    ? `<div class="departure-inline">
        <div style="flex:1">
          <div class="departure-inline__remaining">${remaining || ''}</div>
          <div class="departure-inline__time">${shortTime}</div>
          ${lateWarning}
        </div>
        <span class="departure-inline__target">&rarr; ${Math.round(targetSoc)}%</span>
      </div>`
    : `<div class="departure-inline__empty">
        No departure set &mdash;
        <button class="toggle-link" id="btn-edit-departure-empty">Set departure time</button>
      </div>`;

  return `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <span class="card-title">Next Departure</span>
        <button class="btn-secondary btn-sm" id="btn-edit-departure">Edit</button>
      </div>
      <div class="card-body">
        ${depDisplay}
        <div id="departure-form" style="display:none;margin-top:16px;padding-top:16px;border-top:1px solid var(--border);">
          <div class="form-group">
            <label class="form-label">Departure time</label>
            <input type="datetime-local" class="form-input" id="dep-time-input" value="${toLocalInput(depTime)}">
          </div>
          <div class="form-group">
            <label class="form-label">Target SoC (%)</label>
            <input type="number" class="form-input" id="dep-soc-input" min="0" max="${carMaxSoc}" step="1" value="${Math.min(Math.round(targetSoc), carMaxSoc)}">
            ${ carMaxSoc < 100 ? `<div class="form-hint">Car charge limit is set to ${carMaxSoc}%. To charge higher, update this in Tuning.</div>` : '' }
          </div>
          <div style="display:flex;gap:8px;margin-top:8px;">
            <button class="btn-primary btn-sm" id="btn-save-departure">Save</button>
            <button class="btn-secondary btn-sm" id="btn-cancel-departure">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ── Smart Charging power button (WP3) ──────────────────────────────────────

export function buildSmartChargingControl(state, _conn) {
  const enabled      = Boolean(state.system_enabled);
  const hasPrice     = Boolean(state.has_price_entity);
  const cannotEnable = !enabled && !hasPrice;
  const toggleClass  = enabled ? 'smart-charging-bar__toggle--on' : 'smart-charging-bar__toggle--off';
  const statusText   = enabled ? 'Smart charging on' : 'Smart charging off';
  const tooltip      = cannotEnable
    ? 'Configure an electricity price entity in Tuning to enable smart charging'
    : (enabled ? 'Tap to turn off smart charging' : 'Tap to turn on smart charging');

  // The overview re-renders this button on every state refresh, which would
  // otherwise restart the pulse animation from 0% each time and cause a
  // visible jerk mid-cycle. Phase-lock the animation to the wall clock so a
  // freshly rendered button picks up exactly where the previous one left off.
  const pulseStyle = enabled
    ? ` style="animation-delay: -${Date.now() % 2000}ms;"`
    : '';

  return `
    <div class="smart-charging-bar">
      <span class="smart-charging-bar__label">Smart Charging</span>
      <button type="button"
              class="smart-charging-bar__toggle ${toggleClass}"
              id="smart-charging-power-btn"
              ${ cannotEnable ? 'disabled' : '' }
              title="${tooltip}"
              aria-label="${statusText}"${pulseStyle}>
        ${ enabled ? 'ON' : 'OFF' }
      </button>
    </div>
  `;
}

function wireSmartChargingControl(container, state, conn, onUpdated) {
  const powerBtn = container.querySelector('#smart-charging-power-btn');
  if (!powerBtn) return;

  powerBtn.addEventListener('click', async () => {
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
      onUpdated(newState);
    } catch (e) {
      showToast('Failed to update smart charging.', 'error');
      powerBtn.disabled = !nowEnabled && !state.has_price_entity;
    }
  });
}

// ── Mode ladder (single status line) ───────────────────────────────────────

function computeMode(state, kpis, plan) {
  const powerForecast = Array.isArray(state.power_forecast) ? state.power_forecast : [];
  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const dtSeconds = state.update_interval_s || 1800;
  const dtMs = dtSeconds * 1000;
  const anchorMs = forecastAnchorMs(state);

  const nextWindowStr = () => {
    const idx = powerForecast.findIndex(p => Number(p) > 0.01);
    if (idx < 0) return null;
    return formatTime(new Date(anchorMs + idx * dtMs).toISOString());
  };

  const readyByStr = () => {
    const ms = plan?.targetReachedMs ?? kpis.estimatedFullTime;
    return ms ? formatTime(ms) : null;
  };

  const cheapestStr = () => {
    const prices = priceForecast.map(Number).filter(v => !isNaN(v));
    if (prices.length < 3) return null;
    const ms = cheapestWindowStartMs(priceForecast, dtMs, anchorMs, 3);
    return ms != null ? formatTime(ms) : null;
  };

  let modeClass = 'mode-strip--idle';
  let modeLabel = 'SMART IDLE';
  let modeDetail = '';

  if (!kpis.pluggedIn) {
    modeClass = 'mode-strip--unplugged';
    modeLabel = 'AWAY FROM CHARGER';
    const cheapest = cheapestStr();
    modeDetail = cheapest ? `Cheapest window from ${cheapest}` : 'Plug in to start smart charging';
  } else if (kpis.forceCharging) {
    modeClass = 'mode-strip--charging';
    modeLabel = 'FORCE CHARGING';
    const ready = readyByStr();
    modeDetail = ready ? `Max power · target by ${ready}` : 'Override active · charging at full rate';
  } else if (state.advisory_mode) {
    modeClass = 'mode-strip--advisory';
    modeLabel = 'ADVISORY MODE';
    const ready = readyByStr();
    modeDetail = ready ? `Suggested plan · ready by ${ready}` : 'Follow the plan below when you charge';
  } else if (!kpis.systemEnabled) {
    modeClass = 'mode-strip--manual';
    modeLabel = 'MANUAL CONTROL';
    modeDetail = 'Smart charging off · charger under your control';
  } else if (kpis.isCharging) {
    modeClass = 'mode-strip--charging';
    modeLabel = 'CHARGING NOW';
    const ready = readyByStr();
    modeDetail = ready ? `On schedule · target by ${ready}` : 'Delivering power per the optimizer plan';
  } else {
    const t = nextWindowStr();
    const ready = readyByStr();
    if (t && ready) modeDetail = `Next charge at ${t} · ready by ${ready}`;
    else if (t) modeDetail = `Next charge at ${t}`;
    else if (ready) modeDetail = `On track · ready by ${ready}`;
    else modeDetail = 'Waiting for the cheapest charging window';
  }

  if (kpis.pluggedIn && !kpis.carReachable) modeDetail += ' · car offline';

  return { modeClass, modeLabel, modeDetail };
}

// ── Answer row (plain-language KPIs) ───────────────────────────────────────

function buildAnswerRow(state, kpis, plan) {
  const currency = currencySymbol(state);
  const curLabel = priceCurrencyLabel(currency);
  const soc       = kpis.socPct;
  const targetSoc = kpis.targetSocPct ?? 80;
  const dtSeconds = state.update_interval_s || 1800;
  const dtMs      = dtSeconds * 1000;
  const anchorMs  = forecastAnchorMs(state);

  const priceForecast = Array.isArray(state.price_forecast) ? state.price_forecast : [];
  const prices = priceForecast.map(Number);
  const validPrices = prices.filter(v => !isNaN(v));
  const hasPrice = Boolean(state.has_price_entity) && validPrices.length > 0;

  const advisory      = Boolean(state.advisory_mode);
  const systemEnabled = kpis.systemEnabled;
  const hasPlan       = plan && plan.plannedEnergyKwh != null && plan.plannedEnergyKwh > 0;

  // Energy to target (C.5)
  const energyToTarget = (soc != null && targetSoc != null && kpis.batteryCapacity)
    ? Math.max(0, (targetSoc - soc) / 100 * kpis.batteryCapacity)
    : null;

  // Cell builders — each returns markup or null.
  const cellReadyBy = () => {
    const t = formatTime(plan?.targetReachedMs != null ? plan.targetReachedMs : kpis.estimatedFullTime);
    return cell('READY BY', t, true);
  };
  const cellEstCost = () => hasPlan
    ? cell('EST. COST', plan.estimatedCost != null ? `${plan.estimatedCost.toFixed(2)} ${curLabel}` : '—')
    : null;
  const cellSaving = () => {
    if (!state.has_price_entity) return null;
    const amount = computeDailySavings(state, kpis) ?? 0;
    return cell('SAVED TODAY', `${amount.toFixed(2)} ${curLabel}`, amount > 0,
      'Compared to charging the same energy at today\u2019s average price');
  };
  const cellCheapest = () => {
    if (!hasPrice || validPrices.length < 3) return null;
    const ms = cheapestWindowStartMs(prices, dtMs, anchorMs, 3);
    return cell('CHEAPEST', formatTime(ms != null ? ms : null));
  };
  const cellPriceNow = () => kpis.priceNow != null
    ? cell('PRICE NOW', `${kpis.priceNow.toFixed(2)} ${curLabel}`)
    : (hasPrice ? cell('PRICE NOW', '—') : null);
  const cellToTarget = () => energyToTarget != null
    ? cell('TO TARGET', `+${energyToTarget.toFixed(1)} kWh`)
    : null;

  function cell(label, value, accent = false, title = '') {
    const titleAttr = title ? ` title="${title}"` : '';
    return `<div class="ov-answer"${titleAttr}>
        <span class="ov-answer__value${accent ? ' ov-answer__value--accent' : ''}">${value}</span>
        <span class="ov-answer__label">${label}</span>
      </div>`;
  }

  // Selection per state — savings always shown when a price entity is configured.
  let cells = [];
  if (!kpis.pluggedIn) {
    cells = [cellSaving(), cellCheapest(), cellPriceNow(), cellEstCost(), cellToTarget()];
  } else if (advisory) {
    cells = [cellSaving(), cellReadyBy(), cellEstCost(), cellToTarget(), cellPriceNow()];
  } else if (!systemEnabled) {
    cells = [cellSaving(), cellToTarget(), cellPriceNow(), cellEstCost()];
  } else {
    cells = [cellSaving(), cellReadyBy(), cellEstCost(), cellPriceNow()];
  }

  let shown = cells.filter(Boolean).slice(0, 4);
  if (shown.length === 0) shown = [cell('PRICE NOW', '—')];

  return `<div class="ov-answer-row">${shown.join('')}</div>`;
}

// ── Hero answer block (Tier 1) ─────────────────────────────────────────────

function buildCardNameHtml(title) {
  return `
    <div class="card-name">
      <span class="card-name__text">${title}</span>
      <div class="card-name__rule" aria-hidden="true"></div>
    </div>`;
}

function buildSocBarHtml(soc, minSoc, targetSoc, { chargingActive, unplugged }) {
  const socPct    = Math.max(0, Math.min(100, soc));
  const minPct    = Math.min(100, Math.max(0, minSoc));
  const targetPct = Math.min(100, Math.max(0, targetSoc));
  const belowWidth = `${minPct}%`;
  const restLeft   = `${minPct}%`;
  const restWidth  = `${Math.max(0, 100 - minPct)}%`;
  const rangeLeft  = `${minPct}%`;
  const rangeWidth = `${Math.max(0, targetPct - minPct)}%`;
  const fillWidth  = `${socPct.toFixed(1)}%`;

  let fillMod = '';
  if (socPct < minPct) fillMod = ' ov-soc-bar__fill--below';
  else if (socPct >= targetPct) fillMod = ' ov-soc-bar__fill--above';
  const staleMod = unplugged ? ' ov-soc-bar__fill--stale' : '';

  const showExtension = chargingActive && socPct < targetPct;
  const extLeft  = fillWidth;
  const extWidth = `${Math.max(0, targetPct - socPct).toFixed(1)}%`;

  const barMods = [
    chargingActive ? 'ov-soc-bar--charging' : '',
    socPct >= targetPct ? 'ov-soc-bar--above-target' : '',
    socPct < minPct ? 'ov-soc-bar--undercharged' : '',
  ].filter(Boolean).join(' ');

  return `
    <div class="ov-soc-bar ${barMods}">
      <div class="ov-soc-bar__track">
        <div class="ov-soc-bar__zone ov-soc-bar__zone--below" style="width:${belowWidth};"></div>
        <div class="ov-soc-bar__zone ov-soc-bar__zone--rest" style="left:${restLeft};width:${restWidth};"></div>
        <div class="ov-soc-bar__zone ov-soc-bar__zone--range" style="left:${rangeLeft};width:${rangeWidth};"></div>
        <div class="ov-soc-bar__min-marker" style="left:${rangeLeft};" aria-hidden="true"></div>
        <div class="ov-soc-bar__fill${fillMod}${staleMod}" style="width:${fillWidth};"></div>
        ${ showExtension ? `
        <div class="ov-soc-bar__charge-ext" style="left:${extLeft};width:${extWidth};">
          <span class="ov-soc-bar__charge-flow" aria-hidden="true"></span>
        </div>` : '' }
      </div>
    </div>`;
}

function buildHeroStatus(state, kpis, conn, plan) {
  const soc       = kpis.socPct;
  const minSoc    = kpis.minSocPct    ?? 20;
  const targetSoc = kpis.targetSocPct ?? 80;
  const unplugged = !kpis.pluggedIn;
  const vehicleName = (state.ev_name || 'EV').trim();

  const chargingActive = (kpis.isCharging || kpis.forceCharging)
    && kpis.chargingPower != null;
  const showPower = chargingActive;

  const { modeClass, modeLabel, modeDetail } = computeMode(state, kpis, plan);

  const staleClass = (unplugged && soc != null) ? ' hero-soc-row__soc--stale' : '';
  const socNote = !state.has_soc_sensor
    ? '<span class="text-amber ov-soc-note">manual</span>'
    : (unplugged && soc != null ? '<span class="text-dim ov-soc-note">last reading</span>' : '');

  const socValueHtml = soc != null
    ? `<span class="hero-soc-row__soc${staleClass}">${Math.round(soc)}<span class="hero-soc-row__unit">%</span></span>${socNote}`
    : '<span class="hero-soc-row__soc hero-soc-row__soc--empty">&mdash;</span>';

  const powerHtml = showPower
    ? `<span class="hero-soc-row__power">${kpis.chargingPower.toFixed(1)}<span class="hero-soc-row__unit"> kW</span></span>`
    : '';

  return `
    <div class="ov-hero" style="margin-bottom:16px;">
      ${buildCardNameHtml(vehicleName)}

      <div class="ov-hero__body">
        <div class="hero-soc-row${showPower ? ' hero-soc-row--charging' : ''}">
          <div class="hero-soc-row__left">${socValueHtml}</div>
          <div class="hero-soc-row__right">${powerHtml}</div>
        </div>

        ${ soc != null ? buildSocBarHtml(soc, minSoc, targetSoc, { chargingActive, unplugged }) : '' }

        <div class="hero-mode-row">
          <div class="mode-strip ${modeClass}">
            <span class="mode-strip__label">${modeLabel}</span>
            ${ modeDetail ? `<span class="mode-strip__detail">${modeDetail}</span>` : '' }
          </div>
          ${buildSmartChargingControl(state, conn)}
        </div>

        ${buildAnswerRow(state, kpis, plan)}
      </div>
    </div>
  `;
}

// ── Session card (Tier 4 — collapsible details) ────────────────────────────

function buildSessionCard(state, kpis, plan) {
  const currency = currencySymbol(state);
  const curLabel = priceCurrencyLabel(currency);

  // Plan-level estimated saving (mirrors C.4) — shown as "Est. saving".
  let savings = null;
  if (plan && plan.plannedEnergyKwh != null && plan.plannedEnergyKwh > 0 && plan.estimatedCost != null) {
    const basePrice = kpis.priceNow != null ? kpis.priceNow : kpis.avgForecastPrice;
    if (basePrice != null) {
      const s = plan.plannedEnergyKwh * basePrice - plan.estimatedCost;
      if (s > 0.005) savings = s;
    }
  }

  const forceBtn = kpis.pluggedIn
    ? (kpis.forceCharging
        ? `<button class="btn-danger btn-sm" id="btn-force-charge">&#9889; FORCE CHARGING ACTIVE</button>`
        : `<button class="btn-secondary btn-sm" id="btn-force-charge">&#9889; ${state.advisory_mode ? 'Force Advisory 1h' : 'Force Charge 1h'}</button>`)
    : '';

  return `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <span class="card-title">Session</span>
        <button class="toggle-link" id="btn-toggle-session" aria-expanded="false" aria-controls="session-details-panel">Details &#9660;</button>
      </div>
      <div class="card-body">
        <div id="session-details-panel" style="display:none;">
          <div class="session-kpi-row">
            <div class="session-kpi">
              <div class="session-kpi__value">${kpis.sessionEnergy != null ? kpis.sessionEnergy.toFixed(1) : '0.0'} <span style="font-size:12px;font-weight:400;">kWh</span></div>
              <div class="session-kpi__label">${kpis.pluggedIn ? 'Session Energy' : 'Last Session Energy'}</div>
            </div>
            <div class="session-kpi">
              <div class="session-kpi__value">${kpis.sessionCost != null ? kpis.sessionCost.toFixed(2) : '0.00'} <span style="font-size:12px;font-weight:400;">${curLabel}</span></div>
              <div class="session-kpi__label">${kpis.pluggedIn ? 'Session Cost' : 'Last Session Cost'}</div>
            </div>
            ${ savings != null ? `
            <div class="session-kpi">
              <div class="session-kpi__value">${savings.toFixed(2)} <span style="font-size:12px;font-weight:400;">${curLabel}</span></div>
              <div class="session-kpi__label">Est. Saving</div>
            </div>` : '' }
            ${ forceBtn ? `<div class="session-kpi" style="align-self:flex-end;">${forceBtn}</div>` : '' }
          </div>
        </div>
      </div>
    </div>
  `;
}

// ── Main render ────────────────────────────────────────────────────────────

function buildOverviewMainHtml(state, kpis, conn, plan) {
  return `
    ${buildBanners(state)}
    ${buildHeroStatus(state, kpis, conn, plan)}
    ${buildManualSocCard(state)}

    <div class="card ov-timeline-card" style="margin-bottom:16px;">
      <div class="card-header">
        <span class="card-title">Battery &amp; charging plan</span>
        ${buildTimelineLegend()}
      </div>
      <div class="card-body">${buildUnifiedTimeline(state, kpis, plan)}</div>
    </div>

    ${buildPlanSummary(state, plan)}

    <div class="ov-secondary-grid">
      ${buildTodayScheduleCard(state)}
      ${buildDepartureInline(state, plan)}
      ${buildSessionCard(state, kpis, plan)}
    </div>
  `;
}

function wireOverviewInteractions(container, state, conn, refresh) {
  wireSmartChargingControl(container, state, conn, refresh);

  const sessionToggleBtn = container.querySelector('#btn-toggle-session');
  const sessionPanel     = container.querySelector('#session-details-panel');
  sessionToggleBtn?.addEventListener('click', () => {
    const open = sessionPanel?.style.display !== 'none';
    if (sessionPanel) sessionPanel.style.display = open ? 'none' : 'block';
    sessionToggleBtn.textContent = open ? 'Details ▾' : 'Details ▴';
    sessionToggleBtn.setAttribute('aria-expanded', String(!open));
  });

  const socSlider = container.querySelector('#soc-slider');
  const socNumber = container.querySelector('#soc-number-input');
  if (socSlider && socNumber) {
    socSlider.addEventListener('input', () => { socNumber.value = socSlider.value; });
    socNumber.addEventListener('input', () => { socSlider.value = socNumber.value; });
  }
  const setSocBtn = container.querySelector('#btn-set-soc');
  if (setSocBtn) {
    setSocBtn.addEventListener('click', async () => {
      const soc = parseFloat(socNumber?.value ?? '50');
      if (isNaN(soc) || soc < 0 || soc > 100) { showToast('Invalid SoC (0–100%)', 'error'); return; }
      setSocBtn.disabled = true; setSocBtn.textContent = 'Updating...';
      try {
        await conn.sendCommand('charging_assistant/set_soc', { soc_pct: soc });
        showToast(`SoC set to ${Math.round(soc)}%. Schedule updated.`);
        await refresh();
      } catch (e) {
        showToast('Failed to update SoC.', 'error');
        setSocBtn.disabled = false; setSocBtn.textContent = 'Update Schedule';
      }
    });
  }

  const forceChargeBtn = container.querySelector('#btn-force-charge');
  if (forceChargeBtn) {
    forceChargeBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const isActive = Boolean(state.force_charging);
      forceChargeBtn.disabled = true; forceChargeBtn.textContent = '...';
      try {
        if (isActive) {
          await conn.sendCommand('charging_assistant/cancel_force_charge', {});
          showToast(state.advisory_mode ? 'Advisory override cancelled.' : 'Force charge cancelled.');
        } else {
          await conn.sendCommand('charging_assistant/force_charge', { duration_minutes: 60 });
          showToast(state.advisory_mode ? 'Advisory schedule set to max power for 1h.' : 'Force charge activated for 1h.');
        }
        const sessionPanelOpen = sessionPanel?.style.display !== 'none';
        await refresh();
        if (sessionPanelOpen) {
          const newPanel = container.querySelector('#session-details-panel');
          const newToggleBtn = container.querySelector('#btn-toggle-session');
          if (newPanel) newPanel.style.display = 'block';
          if (newToggleBtn) {
            newToggleBtn.textContent = 'Details ▴';
            newToggleBtn.setAttribute('aria-expanded', 'true');
          }
        }
      } catch (e) {
        showToast('Failed.', 'error');
        forceChargeBtn.disabled = false;
      }
    });
  }

  const depForm = container.querySelector('#departure-form');
  const editDepBtn = container.querySelector('#btn-edit-departure');
  editDepBtn?.addEventListener('click', () => {
    depForm.style.display = depForm.style.display === 'none' ? 'block' : 'none';
  });

  const editDepEmptyBtn = container.querySelector('#btn-edit-departure-empty');
  editDepEmptyBtn?.addEventListener('click', () => {
    if (depForm) depForm.style.display = depForm.style.display === 'none' ? 'block' : 'none';
  });

  container.querySelector('#btn-cancel-departure')?.addEventListener('click', () => {
    if (depForm) depForm.style.display = 'none';
  });

  container.querySelector('#btn-save-departure')?.addEventListener('click', async () => {
    const timeInput = container.querySelector('#dep-time-input');
    const socInput  = container.querySelector('#dep-soc-input');
    const isoTime   = timeInput ? new Date(timeInput.value).toISOString() : null;
    const targetSoc = socInput  ? parseFloat(socInput.value) : 80;
    if (!isoTime || isNaN(new Date(isoTime))) { showToast('Invalid departure time.', 'error'); return; }
    const saveBtn = container.querySelector('#btn-save-departure');
    saveBtn.disabled = true; saveBtn.textContent = 'Saving...';
    try {
      await conn.setDeparture(isoTime, targetSoc);
      showToast('Departure time saved.');
      await refresh();
    } catch (e) {
      showToast('Failed to save departure.', 'error');
      saveBtn.disabled = false; saveBtn.textContent = 'Save';
    }
  });

  container.querySelectorAll('.ov-today-skip-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const scheduleId = btn.dataset.scheduleId;
      const date = btn.dataset.date || todayDateStr();
      const skipped = btn.dataset.skipped === 'true';
      if (!scheduleId) return;

      const prevLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        if (skipped) {
          const result = await conn.resumeScheduleOccurrence(scheduleId, date);
          if (result == null) throw new Error('resume failed');
          showToast('Schedule resumed for today.');
        } else {
          const result = await conn.skipScheduleOccurrence(scheduleId, date);
          if (result == null) throw new Error('skip failed');
          showToast('Occurrence skipped for today.');
        }
        await refresh();
      } catch {
        showToast('Failed to update schedule.', 'error');
        btn.disabled = false;
        btn.textContent = prevLabel;
      }
    });
  });
}

function updateOverview(container, state, conn) {
  const kpis = computeKpis(state);
  const plan = computePlanKpis(state);
  const statusModel = computeStatusBarModel(state, kpis);

  patchSystemStatusBar(container.querySelector('#ov-status-slot .ov-status-bar'), statusModel);

  const mainSlot = container.querySelector('#ov-main-slot');
  if (!mainSlot) return;

  // Skip a background refresh (poll / hass update) while the user is actively
  // dragging/typing the manual SoC input — replacing it mid-interaction is
  // more jarring than showing a slightly stale value for one refresh cycle.
  const activeId = document.activeElement?.id;
  if (activeId === 'soc-slider' || activeId === 'soc-number-input') return;

  // The departure-edit form and session-details panel are toggled open by
  // JS (style.display) rather than re-rendered, so a background refresh
  // would otherwise silently close them and discard an in-progress edit.
  // Capture their state and restore it across the rebuild below.
  const depFormOpen = mainSlot.querySelector('#departure-form')?.style.display === 'block';
  const depTimeVal = mainSlot.querySelector('#dep-time-input')?.value;
  const depSocVal = mainSlot.querySelector('#dep-soc-input')?.value;
  const sessionOpen = mainSlot.querySelector('#session-details-panel')?.style.display === 'block';

  mainSlot.innerHTML = buildOverviewMainHtml(state, kpis, conn, plan);

  if (depFormOpen) {
    const newForm = mainSlot.querySelector('#departure-form');
    if (newForm) {
      newForm.style.display = 'block';
      const newTimeInput = mainSlot.querySelector('#dep-time-input');
      const newSocInput = mainSlot.querySelector('#dep-soc-input');
      if (newTimeInput && depTimeVal) newTimeInput.value = depTimeVal;
      if (newSocInput && depSocVal) newSocInput.value = depSocVal;
    }
  }
  if (sessionOpen) {
    const newPanel = mainSlot.querySelector('#session-details-panel');
    const newToggleBtn = mainSlot.querySelector('#btn-toggle-session');
    if (newPanel) newPanel.style.display = 'block';
    if (newToggleBtn) {
      newToggleBtn.textContent = 'Details ▴';
      newToggleBtn.setAttribute('aria-expanded', 'true');
    }
  }

  const refresh = async () => {
    const newState = await conn.getState();
    updateOverview(container, newState, conn);
  };
  wireOverviewInteractions(container, state, conn, refresh);
}

function mountOverview(container, state, conn) {
  const kpis = computeKpis(state);
  const plan = computePlanKpis(state);
  const statusModel = computeStatusBarModel(state, kpis);

  container.innerHTML = `
    <div id="ov-overview-root">
      <div id="ov-status-slot">${buildSystemStatusCardHtml(statusModel, { enter: true })}</div>
      <div id="ov-main-slot">${buildOverviewMainHtml(state, kpis, conn, plan)}</div>
    </div>
  `;

  settleStatusBarEnter(container.querySelector('#ov-status-slot .ov-status-bar'));

  const refresh = async () => {
    const newState = await conn.getState();
    updateOverview(container, newState, conn);
  };
  wireOverviewInteractions(container, state, conn, refresh);

  return {
    update(newState) {
      updateOverview(container, newState, conn);
    },
  };
}

export function renderOverview(container, state, conn) {
  if (container.querySelector('#ov-overview-root')) {
    updateOverview(container, state, conn);
    return {
      update(newState) {
        updateOverview(container, newState, conn);
      },
    };
  }
  return mountOverview(container, state, conn);
}
