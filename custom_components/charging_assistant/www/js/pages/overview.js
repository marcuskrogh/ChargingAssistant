/**
 * overview.js — EV smart-charging Overview page.
 *
 * Layout: compact system-status bar, hero answer block, Away and Departure
 * next-item sections, then the charging-plan timeline, windows, and the
 * remaining cards. Add reuses the schedules-page form and stays on this page.
 * Single render-then-wire entry point: renderOverview().
 */

import { formatPrice, formatTime, priceCurrencyLabel, currencySymbol, forecastAnchorMs, showToast } from '../utils.js';
import { buildSmartChargingControl, wireSmartChargingControl } from '../ui-smart-charging.js';
import { buildCardNameHtml } from '../ui-card.js';
import { buildTodayScheduleCard, wireTodayScheduleButtons } from '../overview-schedule-today.js';
import { buildNextScheduleSectionsHtml } from '../overview-next-schedules.js';
import {
  buildConfigCardHtml,
  collectDraftFromCard,
  newAwayDraft,
  newDepartureDraft,
  validateDraft,
  wireScheduleConfigFields,
} from '../schedule-config-form.js';
import {
  isOccurrenceEditOpen,
  openOccurrenceEditOverlay,
} from '../schedule-occurrence-edit.js';
import { computeKpis } from '../kpi-engine.js';
import { detectChargingBlocks, formatDayLabel } from '../charging-windows.js';
import { computePlanKpis, computeDailySavings, cheapestWindowStartMs } from '../plan-kpis.js';
import { buildUnifiedTimeline } from '../unified-timeline.js';
import { wireResponsiveChart } from '../chart-primitives.js';
import { withPreservedScroll } from '../scroll-preserve.js';

// ── Banners (Tier 0 — one strip only) ──────────────────────────────────────

function buildBanners(state) {
  if (state.advisory_mode) return buildAdvisoryBanner(state);
  if (!state.has_price_entity) {
    return `
      <div class="banner-advisory">
        <span class="banner-advisory__icon">&#9888;</span>
        <div class="banner-advisory__body">
          <strong class="banner-advisory__title">No electricity price entity</strong>
          Configure a price entity on the Configuration page to enable smart, price-aware charging.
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
    <div class="card card--named card--manual-soc">
      ${buildCardNameHtml('Battery Level', '<span class="manual-input-badge">MANUAL INPUT</span>')}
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

  const blocks = detectChargingBlocks(powerForecast, priceForecast, dtSeconds, anchorMs);
  const fmtTime = d => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  const fmtDay = d => formatDayLabel(d, now);

  const navLink = `<a class="toggle-link" href="#price-forecast">View full price forecast &rarr;</a>`;
  const countLabel = `<span class="card-name__meta">${blocks.length} window${ blocks.length !== 1 ? 's' : '' }</span>`;

  // ── Empty states (still emit a .charge-window shell + currency) ─────────
  if (powerForecast.length === 0) {
    return `
      <div class="card card--named ov-plan-summary" style="margin-bottom:16px;">
        ${buildCardNameHtml('Charging Windows')}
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
      <div class="card card--named ov-plan-summary" style="margin-bottom:16px;">
        ${buildCardNameHtml('Charging Windows')}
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

  const plannedKwh = plan && plan.plannedEnergyKwh != null ? plan.plannedEnergyKwh : null;
  const estCost    = plan && plan.estimatedCost != null ? plan.estimatedCost : null;
  const totals = `
    <div class="ov-plan-totals">
      <span>Planned ${plannedKwh != null ? plannedKwh.toFixed(1) : '0.0'} kWh</span>
      <span>&asymp; ${estCost != null ? estCost.toFixed(2) : '—'} ${curLabel}</span>
    </div>`;

  const windowRows = blocks.map((b) => `
        <div class="charge-window">
          <div style="flex:1">
            <div class="charge-window__day">${fmtDay(b.startTime)}</div>
            <div class="charge-window__time">${fmtTime(b.startTime)} &ndash; ${fmtTime(b.endTime)}</div>
          </div>
          <div class="charge-window__energy">~${b.energyKwh.toFixed(1)} kWh</div>
          <div class="charge-window__price">${b.avgPrice != null ? formatPrice(b.avgPrice, currency) : '&mdash;'}</div>
        </div>`).join('');

  return `
    <div class="card card--named ov-plan-summary" style="margin-bottom:16px;">
      ${buildCardNameHtml('Charging Windows', countLabel)}
      <div class="card-body">
        ${windowRows}
        ${totals}
        ${navLink}
      </div>
    </div>
  `;
}

// ── System status bar (animated connection & activity indicators) ───────────

function computeStatusBarModel(state, kpis) {
  const advisory      = Boolean(state.advisory_mode);
  const systemEnabled = kpis.systemEnabled;
  const hasBackendStatus = state.plug_status && state.location_status
    && state.telemetry_status && state.activity_status;

  if (hasBackendStatus) {
    const plugTone = state.plug_status.tone || 'neutral';
    const locTone = state.location_status.tone || 'neutral';
    const telTone = state.telemetry_status.tone || 'neutral';
    const actTone = state.activity_status.tone || 'neutral';

    let barTone = 'neutral';
    if (actTone === 'charging') barTone = 'charging';
    else if (actTone === 'warn' || plugTone === 'warn') barTone = 'warn';
    else if (actTone === 'live' && kpis.pluggedIn && systemEnabled && kpis.carReachable) {
      barTone = 'live';
    }

    return {
      barTone,
      indicators: [
        { key: 'plug', ...state.plug_status, tone: plugTone },
        { key: 'location', ...state.location_status, tone: locTone },
        { key: 'car', ...state.telemetry_status, tone: telTone },
        { key: 'activity', ...state.activity_status, tone: actTone },
      ],
    };
  }

  const pluggedIn     = kpis.pluggedIn;
  const carReachable  = kpis.carReachable;
  const isCharging    = kpis.isCharging;
  const forceCharging = kpis.forceCharging;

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
      label: kpis.atCharger ? 'At charger' : (kpis.atHome ? 'At home' : 'Away'),
      detail: kpis.atCharger ? 'Home charger' : (kpis.atHome ? 'Not plugged in' : 'Not at charger'),
      tone: kpis.atCharger ? 'ok' : (kpis.atHome ? 'warn' : 'neutral'),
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

  if (kpis.pluggedIn && !kpis.carReachable) {
    modeDetail += kpis.atHome === false ? ' · car away' : ' · car offline';
  }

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
    return cell('READY BY', t);
  };
  const cellEstCost = () => hasPlan
    ? cell('EST. COST', plan.estimatedCost != null ? `${plan.estimatedCost.toFixed(2)} ${curLabel}` : '—')
    : null;
  const cellSaving = () => {
    if (!state.has_price_entity) return null;
    const amount = state.today_savings != null
      ? state.today_savings
      : (computeDailySavings(state, kpis) ?? 0);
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

function buildSocBarHtml(soc, minSoc, targetSoc, { chargingActive, unplugged }) {
  const socPct    = Math.max(0, Math.min(100, soc));
  const minPct    = Math.min(100, Math.max(0, minSoc));
  const targetPct = Math.min(100, Math.max(0, targetSoc));
  const fillWidth = `${socPct.toFixed(1)}%`;

  // Background zones as stacked layers on ONE continuous bar: the neutral
  // base spans the full width, the min→target tint is layered 0→target on
  // top of it, and the below-min stripes 0→min on top of that. Every layer
  // is a rounded capsule, so each section transition shows the same rounded
  // ending as the fill — no gaps and no straight boundary lines.
  const layers = [
    { mod: 'rest',  width: 100 },
    { mod: 'range', width: targetPct },
    { mod: 'below', width: minPct },
  ].filter(l => l.width > 0.5);
  const zonesHtml = layers.map(l =>
    `<div class="ov-soc-bar__zone ov-soc-bar__zone--${l.mod}" style="width:${l.width.toFixed(1)}%;"></div>`,
  ).join('');

  let fillMod = '';
  if (socPct < minPct) fillMod = ' ov-soc-bar__fill--below';
  else if (socPct >= targetPct) fillMod = ' ov-soc-bar__fill--above';
  const staleMod = unplugged ? ' ov-soc-bar__fill--stale' : '';

  const showExtension = chargingActive && socPct < targetPct;
  const extLeft  = fillWidth;
  const extWidth = `${Math.max(0, targetPct - socPct).toFixed(1)}%`;

  const barMods = [
    socPct < minPct ? 'ov-soc-bar--undercharged' : '',
  ].filter(Boolean).join(' ');

  return `
    <div class="ov-soc-bar ${barMods}">
      <div class="ov-soc-bar__track">
        ${zonesHtml}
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
    <div class="card card--named" style="margin-bottom:16px;">
      ${buildCardNameHtml('Session', '<button class="toggle-link" id="btn-toggle-session" aria-expanded="false" aria-controls="session-details-panel">Details &#9660;</button>')}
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

let overviewTimelineCtrl = null;

function buildOverviewSecondaryHtml(state, kpis, plan) {
  return `
    ${buildTodayScheduleCard(state, buildCardNameHtml)}
    ${buildSessionCard(state, kpis, plan)}
  `;
}

function wireOverviewTimeline(mainSlot, state, kpis, plan) {
  const host = mainSlot?.querySelector('.ov-timeline-host');
  overviewTimelineCtrl = wireResponsiveChart(
    host,
    (chartW) => buildUnifiedTimeline(state, kpis, plan, { chartW }),
    overviewTimelineCtrl,
  );
}

function buildOverviewMainHtml(state, kpis, conn, plan) {
  return `
    <div id="ov-banners-slot">${buildBanners(state)}</div>
    <div id="ov-hero-slot">${buildHeroStatus(state, kpis, conn, plan)}</div>
    <div id="ov-next-schedules-slot">${buildNextScheduleSectionsHtml(state)}</div>
    <div id="ov-manual-soc-slot">${buildManualSocCard(state)}</div>

    <div class="card card--named ov-timeline-card" style="margin-bottom:16px;">
      ${buildCardNameHtml('Charging Plan')}
      <div class="card-body ov-timeline-host"></div>
    </div>

    <div id="ov-plan-slot">${buildPlanSummary(state, plan)}</div>

    <div id="ov-secondary-slot" class="ov-secondary-grid">
      ${buildOverviewSecondaryHtml(state, kpis, plan)}
    </div>
  `;
}

function setSlotHtml(slot, html) {
  if (!slot || slot.innerHTML === html) return;
  slot.innerHTML = html;
}

function patchOverviewMain(mainSlot, state, kpis, conn, plan) {
  setSlotHtml(mainSlot.querySelector('#ov-banners-slot'), buildBanners(state));
  setSlotHtml(mainSlot.querySelector('#ov-hero-slot'), buildHeroStatus(state, kpis, conn, plan));
  setSlotHtml(mainSlot.querySelector('#ov-next-schedules-slot'), buildNextScheduleSectionsHtml(state));
  setSlotHtml(mainSlot.querySelector('#ov-manual-soc-slot'), buildManualSocCard(state));
  setSlotHtml(mainSlot.querySelector('#ov-plan-slot'), buildPlanSummary(state, plan));
  setSlotHtml(
    mainSlot.querySelector('#ov-secondary-slot'),
    buildOverviewSecondaryHtml(state, kpis, plan),
  );
  wireOverviewTimeline(mainSlot, state, kpis, plan);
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
        await conn.setSoc(soc);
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
          await conn.cancelForceCharge();
          showToast(state.advisory_mode ? 'Advisory override cancelled.' : 'Force charge cancelled.');
        } else {
          await conn.forceCharge(60);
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

  container.querySelector('#btn-ov-add-away')?.addEventListener('click', (e) => {
    e.preventDefault();
    openOverviewScheduleAdd(container, state, conn, refresh, 'away');
  });
  container.querySelector('#btn-ov-add-departure')?.addEventListener('click', (e) => {
    e.preventDefault();
    openOverviewScheduleAdd(container, state, conn, refresh, 'departure');
  });

  wireTodayScheduleButtons(container, conn, refresh, (scheduleId, date) => {
    openOccurrenceEditOverlay(container, {
      state,
      conn,
      scheduleId,
      date,
      showWeeklyLink: false,
      onOverridesChanged: async (nextOverrides) => {
        state.schedule_overrides = nextOverrides;
        const mainSlot = container.querySelector('#ov-main-slot');
        if (mainSlot) {
          const kpis = computeKpis(state);
          const plan = computePlanKpis(state);
          wireOverviewTimeline(mainSlot, state, kpis, plan);
        }
        await refresh();
      },
    });
  });
}

/**
 * Focused control inside the panel shadow root (document.activeElement is the
 * host custom element while the user is typing in shadow DOM).
 */
function overviewActiveElement(container) {
  const root = container?.getRootNode?.();
  if (root && root.activeElement) return root.activeElement;
  return typeof document !== 'undefined' ? document.activeElement : null;
}

let overviewAddOpen = false;

function overviewAddHost(container) {
  return container?.querySelector?.('#ov-schedule-add-host') || null;
}

function isOverviewAddOpen(container) {
  const host = overviewAddHost(container);
  if (host?.querySelector?.('.sch-config-overlay')) return true;
  return overviewAddOpen && Boolean(host?.innerHTML);
}

function closeOverviewScheduleAdd(container) {
  overviewAddOpen = false;
  const host = overviewAddHost(container);
  if (host) host.innerHTML = '';
}

async function existingSchedulesForAdd(state, conn) {
  if (typeof conn.getSchedules === 'function') {
    const loaded = await conn.getSchedules();
    if (Array.isArray(loaded)) return loaded.slice();
  }
  if (Array.isArray(state.schedules)) return state.schedules.slice();
  return null;
}

function openOverviewScheduleAdd(container, state, conn, refresh, kind) {
  const host = overviewAddHost(container);
  if (!host) return;
  const draft = kind === 'away' ? newAwayDraft() : newDepartureDraft();
  const defaultTargetSoc = state.target_soc_pct ?? 80;
  const defaultMinSoc = state.min_soc_pct ?? 20;
  overviewAddOpen = true;
  host.innerHTML = buildConfigCardHtml(draft, false, defaultTargetSoc, defaultMinSoc);
  const overlay = host.querySelector('.sch-config-overlay');
  if (!overlay) return;
  wireScheduleConfigFields(overlay);

  const close = () => closeOverviewScheduleAdd(container);
  overlay.querySelector('.sch-config-close')?.addEventListener('click', close);
  overlay.querySelector('.sch-config-cancel')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  overlay.querySelector('.sch-config-save')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const next = collectDraftFromCard(overlay, draft, defaultTargetSoc);
    const err = validateDraft(next);
    if (err) {
      showToast(err, 'error');
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Saving...';
    }
    try {
      const existing = await existingSchedulesForAdd(state, conn);
      if (!existing) throw new Error('schedules unavailable');
      const idx = existing.findIndex((s) => (s.id || s.schedule_id) === next.id);
      if (idx >= 0) existing[idx] = next;
      else existing.push(next);
      const result = await conn.saveSchedules(existing);
      if (result == null) throw new Error('save failed');
      showToast('Schedule saved.');
      closeOverviewScheduleAdd(container);
      await refresh();
    } catch {
      showToast('Failed to save schedule.', 'error');
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Save';
      }
    }
  });
}

function shouldHoldOverviewMain(container) {
  if (isOccurrenceEditOpen(container)) return true;
  if (isOverviewAddOpen(container)) return true;
  const activeId = overviewActiveElement(container)?.id;
  return activeId === 'soc-slider' || activeId === 'soc-number-input';
}

function updateOverview(container, state, conn) {
  const kpis = computeKpis(state);
  const plan = computePlanKpis(state);
  const statusModel = computeStatusBarModel(state, kpis);

  patchSystemStatusBar(container.querySelector('#ov-status-slot .ov-status-bar'), statusModel);

  const mainSlot = container.querySelector('#ov-main-slot');
  if (!mainSlot) return;

  // Skip tearing down editors on poll / hass updates. Replacing #ov-secondary-slot
  // (or the occurrence overlay) closes native date/time pickers even if values
  // are restored afterwards.
  if (shouldHoldOverviewMain(container)) return;

  // The session-details panel is toggled open by JS (style.display) rather than
  // re-rendered; capture and restore it across the rebuild below.
  const sessionOpen = mainSlot.querySelector('#session-details-panel')?.style.display === 'block';

  withPreservedScroll(container, () => {
    if (!mainSlot.querySelector('#ov-hero-slot')) {
      mainSlot.innerHTML = buildOverviewMainHtml(state, kpis, conn, plan);
      wireOverviewTimeline(mainSlot, state, kpis, plan);
    } else {
      patchOverviewMain(mainSlot, state, kpis, conn, plan);
    }
  });

  if (sessionOpen) {
    const newPanel = mainSlot.querySelector('#session-details-panel');
    const newToggleBtn = mainSlot.querySelector('#btn-toggle-session');
    if (newPanel) newPanel.style.display = 'block';
    if (newToggleBtn) {
      newToggleBtn.textContent = 'Details ▴';
      newToggleBtn.setAttribute('aria-expanded', 'true');
    }
  }

  const refresh = async (refreshOptions) => {
    const newState = await conn.getState();
    updateOverview(container, newState, conn, refreshOptions || {});
  };
  wireOverviewInteractions(container, state, conn, refresh);
}

function mountOverview(container, state, conn) {
  const kpis = computeKpis(state);
  const plan = computePlanKpis(state);
  const statusModel = computeStatusBarModel(state, kpis);
  overviewAddOpen = false;

  container.innerHTML = `
    <div id="ov-overview-root">
      <div id="ov-status-slot">${buildSystemStatusCardHtml(statusModel, { enter: true })}</div>
      <div id="ov-main-slot">${buildOverviewMainHtml(state, kpis, conn, plan)}</div>
      <div id="ov-schedule-add-host"></div>
    </div>
  `;

  settleStatusBarEnter(container.querySelector('#ov-status-slot .ov-status-bar'));

  wireOverviewTimeline(container.querySelector('#ov-main-slot'), state, kpis, plan);

  const refresh = async (refreshOptions) => {
    const newState = await conn.getState();
    updateOverview(container, newState, conn, refreshOptions || {});
  };
  wireOverviewInteractions(container, state, conn, refresh);

  return {
    update(newState) {
      updateOverview(container, newState, conn);
    },
    destroy() {
      overviewTimelineCtrl?.disconnect();
      overviewTimelineCtrl = null;
    },
  };
}

export function renderOverview(container, state, conn) {
  if (state.panel_loaded === false) {
    container.innerHTML = '<div id="ov-overview-root"><div class="loading">CONNECTING…</div></div>';
    return {
      update(newState) {
        if (newState.panel_loaded === false) return;
        const page = mountOverview(container, newState, conn);
        this.update = page.update.bind(page);
        if (page.destroy) this.destroy = page.destroy.bind(page);
      },
    };
  }
  if (container.querySelector('#ov-overview-root')) {
    updateOverview(container, state, conn);
    return {
      update(newState) {
        updateOverview(container, newState, conn);
      },
      destroy() {
        overviewTimelineCtrl?.disconnect();
        overviewTimelineCtrl = null;
      },
    };
  }
  return mountOverview(container, state, conn);
}
