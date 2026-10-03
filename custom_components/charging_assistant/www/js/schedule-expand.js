/**
 * Client-side expansion of typed schedules into dated occurrences.
 * Shared by the schedules page and the overview next-item sections.
 */
import { scheduleDayIndex } from './timeline-constraints.js';
import { dateStrFromDate } from './utils.js';
import { getScheduleOverride } from './schedule-occurrence-edit.js';

const DAY_MS = 86400000;

function isScheduleSkipped(scheduleId, dateStr, skips) {
  if (!scheduleId || !Array.isArray(skips)) return false;
  return skips.some((s) => s.schedule_id === scheduleId && s.date === dateStr);
}

function applyOccurrenceOverride(occurrence, override) {
  if (!override) return occurrence;
  const out = { ...occurrence };
  for (const key of ['time', 'target_soc', 'away_start', 'away_end', 'departure_at_start']) {
    if (key in override) out[key] = override[key];
  }
  return out;
}

/**
 * Expand schedules into concrete occurrences over a date range.
 * Mirrors backend schedule_occurrences; filters per-schedule skips.
 */
export function expandSchedulesForRange(
  schedules,
  startDate,
  numDays,
  skips = [],
  defaultTargetSoc = 80,
  overrides = [],
) {
  const out = [];
  const start = startDate instanceof Date ? new Date(startDate) : new Date(startDate);
  start.setHours(0, 0, 0, 0);

  for (const raw of schedules || []) {
    if (raw.enabled === false) continue;
    const scheduleId = raw.id || raw.schedule_id || null;
    const schedType = raw.type;

    for (let offset = 0; offset < numDays; offset++) {
      const d = new Date(start.getTime() + offset * DAY_MS);
      const dateStr = dateStrFromDate(d);
      if (scheduleId && isScheduleSkipped(scheduleId, dateStr, skips)) continue;

      const weekday = scheduleDayIndex(d);

      if (!schedType) {
        const days = Array.isArray(raw.days) ? raw.days : [];
        if (!days.includes(weekday)) continue;
        if (raw.away_start && raw.away_end) {
          out.push({
            schedule_id: scheduleId,
            type: 'away',
            date: dateStr,
            away_start: raw.away_start,
            away_end: raw.away_end,
          });
        }
        if (raw.time) {
          out.push({
            schedule_id: scheduleId,
            type: 'departure',
            date: dateStr,
            time: raw.time,
            target_soc: raw.target_soc ?? 80,
          });
        }
        continue;
      }

      if (schedType === 'away') {
        const days = Array.isArray(raw.days) ? raw.days : [];
        if (!days.includes(weekday)) continue;
        const occ = {
          schedule_id: scheduleId,
          type: 'away',
          date: dateStr,
          away_start: raw.away_start || '08:00',
          away_end: raw.away_end || '16:00',
          departure_at_start: raw.departure_at_start === true,
        };
        if (occ.departure_at_start) occ.target_soc = defaultTargetSoc;
        out.push(occ);
        continue;
      }

      if (schedType === 'departure') {
        const recurring = raw.recurring !== false;
        if (recurring) {
          const days = Array.isArray(raw.days) ? raw.days : [];
          if (!days.includes(weekday)) continue;
          out.push({
            schedule_id: scheduleId,
            type: 'departure',
            date: dateStr,
            time: raw.time || '07:00',
          });
        } else {
          const dtStr = raw.datetime || '';
          const depDt = dtStr ? new Date(dtStr) : null;
          if (!depDt || isNaN(depDt.getTime())) continue;
          if (dateStrFromDate(depDt) !== dateStr) continue;
          const occ = {
            schedule_id: scheduleId,
            type: 'departure',
            date: dateStr,
            time: depDt.toLocaleTimeString(undefined, {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            }),
            datetime: dtStr,
          };
          if (raw.target_soc != null) occ.target_soc = raw.target_soc;
          else occ.target_soc = defaultTargetSoc;
          out.push(occ);
        }
      }
    }
  }

  return out.map((occ) => applyOccurrenceOverride(
    occ,
    getScheduleOverride(occ.schedule_id, occ.date, overrides),
  ));
}
