/**
 * scroll-preserve.js — save/restore vertical scroll across DOM updates.
 *
 * On mobile the panel scroll container is `.shell` inside the shadow root
 * (see industrial.css). Replacing large innerHTML blocks without preserving
 * scrollTop causes the browser to clamp or re-anchor scroll position,
 * producing the "snap back" jumps users report while reading lower on a page.
 */

/**
 * Locate the panel's vertical scroll container for an element inside it.
 * @param {Element|null|undefined} fromEl
 * @returns {Element|null}
 */
export function getPanelScrollContainer(fromEl) {
  const root = fromEl?.getRootNode?.();
  if (root && typeof root.querySelector === 'function') {
    const shell = root.querySelector('.shell');
    if (shell) return shell;
  }
  return null;
}

/**
 * Run `updateFn` while preserving `.shell` scrollTop (when present).
 * Restores immediately and again on the next animation frame so layout
 * shifts from deferred chart paints do not leave scroll offset wrong.
 *
 * @param {Element|null|undefined} fromEl - any element inside the panel
 * @param {() => void} updateFn
 */
export function withPreservedScroll(fromEl, updateFn) {
  const scroller = getPanelScrollContainer(fromEl);
  const scrollTop = scroller?.scrollTop ?? 0;
  updateFn();
  if (!scroller) return;
  const restore = () => {
    scroller.scrollTop = scrollTop;
  };
  restore();
  if (typeof requestAnimationFrame !== 'undefined') {
    requestAnimationFrame(restore);
  }
}
