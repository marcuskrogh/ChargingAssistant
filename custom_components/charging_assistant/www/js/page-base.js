/**
 * page-base.js — shared page lifecycle factory for panel pages.
 *
 * Pages export a render function returning { update, destroy }.
 * This helper standardises full-rerender pages that only need a paint hook.
 */

/**
 * @param {HTMLElement} container
 * @param {object} state
 * @param {object} conn
 * @param {(container: HTMLElement, state: object, conn: object) => void} paint
 * @param {object} [opts]
 * @param {(newState: object, prevState: object) => boolean} [opts.shouldUpdate]
 */
export function createFullRenderPage(container, state, conn, paint, {
  shouldUpdate = () => true,
} = {}) {
  let currentState = state;
  paint(container, currentState, conn);

  return {
    update(newState) {
      if (!shouldUpdate(newState, currentState)) return;
      currentState = newState;
      paint(container, currentState, conn);
    },
    destroy() {},
  };
}
