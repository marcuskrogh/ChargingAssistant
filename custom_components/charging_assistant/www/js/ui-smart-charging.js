/**
 * ui-smart-charging.js — shared Smart Charging toggle control.
 */
import { showToast } from './utils.js';

export function buildSmartChargingControl(state, _conn) {
  const enabled      = Boolean(state.system_enabled);
  const hasPrice     = Boolean(state.has_price_entity);
  const cannotEnable = !enabled && !hasPrice;
  const toggleClass  = enabled ? 'smart-charging-bar__toggle--on' : 'smart-charging-bar__toggle--off';
  const statusText   = enabled ? 'Smart charging on' : 'Smart charging off';
  const tooltip      = cannotEnable
    ? 'Configure an electricity price entity on the Configuration page to enable smart charging'
    : (enabled ? 'Tap to turn off smart charging' : 'Tap to turn on smart charging');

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

/**
 * Wire the smart-charging toggle inside `container`.
 *
 * @param {HTMLElement} container
 * @param {object} state
 * @param {object} conn
 * @param {(newState: object) => void} onUpdated
 */
export function wireSmartChargingControl(container, state, conn, onUpdated) {
  const powerBtn = container.querySelector('#smart-charging-power-btn');
  if (!powerBtn) return;

  powerBtn.addEventListener('click', async () => {
    const nowEnabled = Boolean(state.system_enabled);
    const next       = !nowEnabled;

    if (next && !state.has_price_entity) {
      showToast(
        'Configure an electricity price entity on the Configuration page to enable smart charging.',
        'error',
      );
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
