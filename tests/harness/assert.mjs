/** Shared assertion helper for Node test harnesses. */
export function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}

/** Poll until `predicate` holds. Boot imports can outrun a fixed 50ms sleep. */
export async function waitUntil(predicate, message, timeoutMs = 2000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) assert(false, message);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
