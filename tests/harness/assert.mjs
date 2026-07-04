/** Shared assertion helper for Node test harnesses. */
export function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}
