/**
 * Harness for toast helpers — toasts must render inside the panel shadow root.
 * Run: node tests/toast.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// showToast schedules a real 3s dismiss timer; capture it instead of letting
// it keep the node process alive for the full duration.
const scheduledDismissals = [];
globalThis.setTimeout = (fn, ms) => {
  scheduledDismissals.push(ms);
  return { unref() {} };
};

const { initToast, showToast } = await import(
  pathToFileURL(join(ROOT, 'custom_components/charging_assistant/www/js/utils.js')).href
);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const shadowChildren = [];
const shadowRoot = {
  appendChild(el) {
    shadowChildren.push(el);
    return el;
  },
};

const bodyChildren = [];
globalThis.document = {
  body: {
    appendChild(el) {
      bodyChildren.push(el);
      return el;
    },
  },
  createElement(tag) {
    return {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      remove() {},
    };
  },
};

initToast(shadowRoot);
showToast('Saved', 'success');
showToast('Failed', 'error');

assert(shadowChildren.length === 2, 'toasts should append to shadow root');
assert(shadowChildren[0].className === 'toast toast--success', 'success class');
assert(shadowChildren[0].textContent === 'Saved', 'success message');
assert(shadowChildren[1].className === 'toast toast--error', 'error class');
assert(bodyChildren.length === 0, 'should not append to document.body when host is set');
assert(scheduledDismissals.length === 2, 'each toast schedules an auto-dismiss');
assert(scheduledDismissals.every((ms) => ms === 3000), 'dismiss after 3s');

console.log('toast.harness.mjs: all tests passed');
