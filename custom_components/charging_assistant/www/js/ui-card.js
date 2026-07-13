/**
 * ui-card.js — shared card chrome helpers.
 */

/**
 * Reusable card name header row (title + optional trailing action HTML).
 *
 * @param {string} title
 * @param {string} [actionHtml='']
 * @returns {string}
 */
export function buildCardNameHtml(title, actionHtml = '') {
  return `
    <div class="card-name">
      <div class="card-name__row">
        <span class="card-name__text">${title}</span>
        ${actionHtml}
      </div>
      <div class="card-name__rule" aria-hidden="true"></div>
    </div>`;
}
