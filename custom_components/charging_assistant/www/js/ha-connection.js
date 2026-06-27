/**
 * ha-connection.js
 * HAConnection — thin wrapper around hass.connection.sendMessagePromise()
 * that exposes all 7 Charging Assistant WebSocket commands.
 *
 * Pattern adapted from HeatingAssistant/www/js/ha-connection.js.
 */

export class HAConnection {
  constructor(hass) {
    this._hass = hass;
  }

  /** Called by the panel on every hass update so we always use the latest
   *  connection (token refreshes, reconnects, etc.). */
  updateHass(hass) {
    this._hass = hass;
  }

  // ── Low-level send ─────────────────────────────────────────────────────

  /**
   * Send a WebSocket command and return the result.
   * Prefers hass.callWS (HA 2022.6+) and falls back to the lower-level
   * sendMessagePromise for older installs.
   *
   * @param {string} type   - WebSocket message type, e.g. 'charging_assistant/get_panel_state'
   * @param {object} params - Additional fields merged into the message object
   * @returns {Promise<any>}
   */
  async sendCommand(type, params = {}) {
    const msg = { type, ...params };
    if (typeof this._hass.callWS === 'function') {
      return this._hass.callWS(msg);
    }
    return this._hass.connection.sendMessagePromise(msg);
  }

  // ── Public API ─────────────────────────────────────────────────────────

  /**
   * Fetch the full coordinator panel state.
   * Returns the state dict or {} on failure.
   */
  async getState() {
    try {
      const result = await this.sendCommand('charging_assistant/get_panel_state');
      return (result && typeof result === 'object') ? result : {};
    } catch (e) {
      console.warn('[HAConnection] getState failed:', e);
      return {};
    }
  }

  /**
   * Fetch the integration configuration dict.
   * Returns the config object or null on failure.
   */
  async getConfig() {
    try {
      const result = await this.sendCommand('charging_assistant/get_config');
      return (result && typeof result === 'object') ? result : null;
    } catch (e) {
      console.warn('[HAConnection] getConfig failed:', e);
      return null;
    }
  }

  /**
   * Enable or disable smart charging.
   * @param {boolean} enabled
   */
  async setSmartCharging(enabled) {
    try {
      return await this.sendCommand('charging_assistant/set_smart_charging', { enabled });
    } catch (e) {
      console.warn('[HAConnection] setSmartCharging failed:', e);
      return null;
    }
  }

  /**
   * Set a departure time and target SoC.
   * @param {string} departureTime - ISO 8601 datetime string
   * @param {number} targetSoc     - Target state-of-charge in percent (0–100)
   */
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

  /**
   * Force-charge at maximum power for a fixed number of minutes.
   * @param {number} durationMinutes
   */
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

  /**
   * Retrieve the list of saved charging schedules.
   * Returns an array (possibly empty) or null on failure.
   */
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

  /**
   * Persist a list of charging schedules.
   * @param {Array} schedules - Array of schedule objects
   */
  async saveSchedules(schedules) {
    try {
      return await this.sendCommand('charging_assistant/save_schedules', { schedules });
    } catch (e) {
      console.warn('[HAConnection] saveSchedules failed:', e);
      return null;
    }
  }
}
