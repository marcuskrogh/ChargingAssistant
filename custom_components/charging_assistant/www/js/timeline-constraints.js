/**
 * timeline-constraints.js — schedule away/departure constraints for charts.
 */

import { chartTimeLabel } from './chart-primitives.js';
import { dateStrFromDate } from './utils.js';

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DAY_FULL = [
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
];

/**
 * Map JS Date weekday (Sun=0) to schedule day index (Mon=0 … Sun=6).
 */
export function scheduleDayIndex(date) {
  return (date.getDay() + 6) % 7;
}

/**
 * Combine a calendar date with an "HH:MM" string → epoch ms (local time).
 */
export function combineDateAndTime(date, hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return NaN;
  const parts = hhmm.split(':');
  if (parts.length < 2) return NaN;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return NaN;
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

export function getScheduleOverride(scheduleId, dateStr, overrides) {
  if (!scheduleId || !Array.isArray(overrides)) return null;
  return overrides.find((o) => o.schedule_id === scheduleId && o.date === dateStr) || null;
}

function _scheduleId(sch) {
  return sch.id || sch.schedule_id || null;
}

function _isOccurrenceSkipped(scheduleId, dateStr, globalSkipDates, scheduleSkips) {
  if (globalSkipDates.has(dateStr)) return true;
  if (scheduleId && scheduleSkips.some(
    (s) => s.schedule_id === scheduleId && s.date === dateStr,
  )) {
    return true;
  }
  return false;
}

function _overrideField(override, key, fallback) {
  if (override && Object.prototype.hasOwnProperty.call(override, key)) {
    return override[key];
  }
  return fallback;
}

function _pushAwayWindow(away, day, sch, awayStart, awayEnd, domainStartMs, domainEndMs, DAY_MS) {
  const scheduleId = _scheduleId(sch);
  const startMs = combineDateAndTime(day, awayStart);
  let endMs = combineDateAndTime(day, awayEnd);
  if (isNaN(startMs) || isNaN(endMs)) return;
  if (endMs <= startMs) endMs += DAY_MS;
  const clipStart = Math.max(startMs, domainStartMs);
  const clipEnd = Math.min(endMs, domainEndMs);
  if (clipEnd > clipStart) {
    away.push({ startMs: clipStart, endMs: clipEnd, scheduleId });
  }
}

function _pushDepartureMarker(departures, depMs, targetSoc, scheduleId, domainStartMs, domainEndMs) {
  if (isNaN(depMs) || depMs < domainStartMs || depMs > domainEndMs) return;
  const socPart = targetSoc != null ? ` ${Math.round(targetSoc)}%` : '';
  departures.push({
    ms: depMs,
    label: `Dep ${chartTimeLabel(depMs)}${socPart}`,
    scheduleId,
  });
}

/**
 * Collect away windows and departure markers overlapping a timeline domain.
 * Supports typed schedules (departure/away), per-schedule skips, and legacy rows.
 *
 * @returns {{
 *   away: Array<{startMs:number,endMs:number,scheduleId?:string}>,
 *   departures: Array<{ms:number,label:string,scheduleId?:string}>
 * }}
 */
export function computeTimelineConstraints(state, domainStartMs, domainEndMs) {
  const away = [];
  const departures = [];
  const schedules = Array.isArray(state.schedules) ? state.schedules : [];
  const globalSkipDates = new Set(
    Array.isArray(state.schedule_skip_dates) ? state.schedule_skip_dates : [],
  );
  const scheduleSkips = Array.isArray(state.schedule_skips) ? state.schedule_skips : [];
  const scheduleOverrides = Array.isArray(state.schedule_overrides) ? state.schedule_overrides : [];
  const defaultTargetSoc = state.target_soc_pct ?? 80;

  const dayStart = new Date(domainStartMs);
  dayStart.setHours(0, 0, 0, 0);
  const DAY_MS = 86400000;

  for (let dayMs = dayStart.getTime(); dayMs <= domainEndMs; dayMs += DAY_MS) {
    const day = new Date(dayMs);
    const dateStr = dateStrFromDate(day);
    const weekday = scheduleDayIndex(day);

    for (const sch of schedules) {
      if (sch.enabled === false) continue;
      const scheduleId = _scheduleId(sch);
      if (_isOccurrenceSkipped(scheduleId, dateStr, globalSkipDates, scheduleSkips)) continue;

      const override = getScheduleOverride(scheduleId, dateStr, scheduleOverrides);
      const schedType = sch.type;
      const isLegacy = !schedType;

      if (isLegacy) {
        const days = Array.isArray(sch.days) ? sch.days : [];
        if (!days.includes(weekday)) continue;

        if (sch.away_start && sch.away_end) {
          _pushAwayWindow(
            away, day, sch,
            _overrideField(override, 'away_start', sch.away_start),
            _overrideField(override, 'away_end', sch.away_end),
            domainStartMs, domainEndMs, DAY_MS,
          );
        }
        if (sch.time) {
          const depMs = combineDateAndTime(
            day, _overrideField(override, 'time', sch.time),
          );
          _pushDepartureMarker(
            departures, depMs,
            _overrideField(override, 'target_soc', sch.target_soc ?? defaultTargetSoc),
            scheduleId,
            domainStartMs, domainEndMs,
          );
        }
        continue;
      }

      if (schedType === 'away') {
        const days = Array.isArray(sch.days) ? sch.days : [];
        if (!days.includes(weekday)) continue;
        const awayStart = _overrideField(override, 'away_start', sch.away_start);
        const awayEnd = _overrideField(override, 'away_end', sch.away_end);
        _pushAwayWindow(
          away, day, sch, awayStart, awayEnd,
          domainStartMs, domainEndMs, DAY_MS,
        );
        const depAtStart = _overrideField(
          override, 'departure_at_start', sch.departure_at_start === true,
        );
        if (depAtStart === true) {
          const depMs = combineDateAndTime(day, awayStart || '08:00');
          _pushDepartureMarker(
            departures, depMs, defaultTargetSoc, scheduleId,
            domainStartMs, domainEndMs,
          );
        }
        continue;
      }

      if (schedType === 'departure') {
        const recurring = sch.recurring !== false;
        if (recurring) {
          const days = Array.isArray(sch.days) ? sch.days : [];
          if (!days.includes(weekday)) continue;
          const depMs = combineDateAndTime(
            day, _overrideField(override, 'time', sch.time || '07:00'),
          );
          _pushDepartureMarker(
            departures, depMs,
            _overrideField(override, 'target_soc', defaultTargetSoc),
            scheduleId,
            domainStartMs, domainEndMs,
          );
        } else {
          let depMs = sch.datetime ? Date.parse(sch.datetime) : NaN;
          if (!isNaN(depMs)) {
            const depDay = new Date(depMs);
            if (dateStrFromDate(depDay) !== dateStr) continue;
            if (override?.time) {
              depMs = combineDateAndTime(day, override.time);
            }
            _pushDepartureMarker(
              departures, depMs,
              _overrideField(override, 'target_soc', sch.target_soc ?? defaultTargetSoc),
              scheduleId,
              domainStartMs, domainEndMs,
            );
          }
        }
      }
    }
  }

  const oneOff = state.departure_time ? Date.parse(state.departure_time) : NaN;
  if (!isNaN(oneOff) && oneOff >= domainStartMs && oneOff <= domainEndMs) {
    const label = `Dep ${chartTimeLabel(oneOff)}`;
    if (!departures.some((d) => Math.abs(d.ms - oneOff) < 60000)) {
      departures.push({ ms: oneOff, label });
    }
  }

  away.sort((a, b) => a.startMs - b.startMs);
  departures.sort((a, b) => a.ms - b.ms);
  return { away, departures };
}