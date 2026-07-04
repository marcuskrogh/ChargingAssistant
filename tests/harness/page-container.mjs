/** Shared minimal page container for Node test harnesses. */
import { assert } from './assert.mjs';

export function createContainer() {
  const container = {
    innerHTML: '',
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  };
  return container;
}

export { assert };
