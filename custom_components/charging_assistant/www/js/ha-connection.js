/**
 * ha-connection.js
 * HAConnection — thin wrapper around hass.connection.sendMessagePromise()
 * that exposes all Charging Assistant WebSocket commands.
 */

export class HAConnection {
  constructor(hass) {
    this._hass = hass;
  }

  /** Called by the panel on every hass update so we always use the latest connection. */
  updateHass(hass) {
    this._hass = hass;
  }

  // ── Low-level send ─────────────────────────────────────────────────────

  async sendCommand(type, params = {}) {
    const msg = { type, ...params };
    if (typeof this._hass.callWS === 'function') {
      return this._hass.callWS(msg);
    }
    return this._hass.connection.sendMessagePromise(msg);
  }

  // ── Public API ─────────────────────────────────────────────────────────

  async getState() {
    try {
      const result = await this.sendCommand('charging_assistant/get_panel_state');
      return (result && typeof result === 'object') ? result : {};
    } catch (e) {
      console.warn('[HAConnection] getState failed:', e);
      return {};
    }
  }

  async getStatistics() {
    try {
      const result = await this.sendCommand('charging_assistant/get_statistics');
      return (result && typeof result === 'object') ? result : null;
    } catch (e) {
      console.warn('[HAConnection] getStatistics failed:', e);
      return null;
    }
  }

  async getMonthComparison(months) {
    try {
      const result = await this.sendCommand('charging_assistant/get_month_comparison', { months });
      return (result && typeof result === 'object') ? result : null;
    } catch (e) {
      console.warn('[HAConnection] getMonthComparison failed:', e);
      return null;
    }
  }

  async getConfig() {
    try {
      const result = await this.sendCommand('charging_assistant/get_config');
      return (result && typeof result === 'object') ? result : null;
    } catch (e) {
      console.warn('[HAConnection] getConfig failed:', e);
      return null;
    }
  }

  async updateConfig(updates) {
    try {
      return await this.sendCommand('charging_assistant/update_config', updates);
    } catch (e) {
      console.warn('[HAConnection] updateConfig failed:', e);
      return null;
    }
  }

  async setSmartCharging(enabled) {
    try {
      return await this.sendCommand('charging_assistant/set_smart_charging', { enabled });
    } catch (e) {
      console.warn('[HAConnection] setSmartCharging failed:', e);
      return null;
    }
  }

  async setDeparture(departureTime, targetSoc) {
    try {
      return await this.sendCommand('charging_assistant/set_departure', {
        departure_time: departureTime,
        target_soc: targetSoc,
      });
    } catch (e) {
      console.warn('[HAConnection] setDeparture failed:', e);
      return null;
    }
  }

  async forceCharge(durationMinutes) {
    try {
      return await this.sendCommand('charging_assistant/force_charge', {
        duration_minutes: durationMinutes,
      });
    } catch (e) {
      console.warn('[HAConnection] forceCharge failed:', e);
      return null;
    }
  }

  async getSchedules() {
    try {
      const result = await this.sendCommand('charging_assistant/get_schedules');
      if (result && Array.isArray(result.schedules)) return result.schedules;
      if (Array.isArray(result)) return result;
      return [];
    } catch (e) {
      console.warn('[HAConnection] getSchedules failed:', e);
      return null;
    }
  }

  async saveSchedules(schedules) {
    try {
      return await this.sendCommand('charging_assistant/save_schedules', { schedules });
    } catch (e) {
      console.warn('[HAConnection] saveSchedules failed:', e);
      return null;
    }
  }

  async skipScheduleDate(date = null) {
    try {
      const params = date ? { date } : {};
      return await this.sendCommand('charging_assistant/skip_schedule_date', params);
    } catch (e) {
      console.warn('[HAConnection] skipScheduleDate failed:', e);
      return null;
    }
  }

  async resumeScheduleDate(date = null) {
    try {
      const params = date ? { date } : {};
      return await this.sendCommand('charging_assistant/resume_schedule_date', params);
    } catch (e) {
      console.warn('[HAConnection] resumeScheduleDate failed:', e);
      return null;
    }
  }

  async skipScheduleOccurrence(scheduleId, date = null) {
    try {
      const params = { schedule_id: scheduleId };
      if (date) params.date = date;
      return await this.sendCommand('charging_assistant/skip_schedule_occurrence', params);
    } catch (e) {
      console.warn('[HAConnection] skipScheduleOccurrence failed:', e);
      return null;
    }
  }

  async resumeScheduleOccurrence(scheduleId, date = null) {
    try {
      const params = { schedule_id: scheduleId };
      if (date) params.date = date;
      return await this.sendCommand('charging_assistant/resume_schedule_occurrence', params);
    } catch (e) {
      console.warn('[HAConnection] resumeScheduleOccurrence failed:', e);
      return null;
    }
  }

  async getScheduleSkips() {
    try {
      const result = await this.sendCommand('charging_assistant/get_schedule_skips');
      if (result && Array.isArray(result.skips)) return result.skips;
      return [];
    } catch (e) {
      console.warn('[HAConnection] getScheduleSkips failed:', e);
      return null;
    }
  }

  async setScheduleOccurrenceOverride(override) {
    try {
      return await this.sendCommand('charging_assistant/set_schedule_occurrence_override', override);
    } catch (e) {
      console.warn('[HAConnection] setScheduleOccurrenceOverride failed:', e);
      return null;
    }
  }

  async clearScheduleOccurrenceOverride(scheduleId, date = null) {
    try {
      const params = { schedule_id: scheduleId };
      if (date) params.date = date;
      return await this.sendCommand('charging_assistant/clear_schedule_occurrence_override', params);
    } catch (e) {
      console.warn('[HAConnection] clearScheduleOccurrenceOverride failed:', e);
      return null;
    }
  }

  async getLearnedSchedule() {
    try {
      const result = await this.sendCommand('charging_assistant/get_learned_schedule');
      return (result && typeof result === 'object') ? result : null;
    } catch (e) {
      console.warn('[HAConnection] getLearnedSchedule failed:', e);
      return null;
    }
  }

  async trainScheduleModel() {
    try {
      const result = await this.sendCommand('charging_assistant/train_schedule_model');
      return (result && typeof result === 'object') ? result : null;
    } catch (e) {
      console.warn('[HAConnection] trainScheduleModel failed:', e);
      return null;
    }
  }

  async recalculate() {
    try {
      return await this.sendCommand('charging_assistant/recalculate');
    } catch (e) {
      console.warn('[HAConnection] recalculate failed:', e);
      return null;
    }
  }

  async resetSession() {
    try {
      return await this.sendCommand('charging_assistant/reset_session');
    } catch (e) {
      console.warn('[HAConnection] resetSession failed:', e);
      return null;
    }
  }
}
