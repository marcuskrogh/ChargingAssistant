/**
 * Harness: shared utils.js helpers used across panel pages.
 * Run via: node tests/utils.harness.mjs
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const { todayDateStr, dateStrFromDate, forecastAnchorMs } = await import(
    pathToFileURL(join(WWW, 'js/utils.js')).href
  );

  const fixed = new Date('2026-07-04T15:30:00');
  assert(dateStrFromDate(fixed) === '2026-07-04', 'dateStrFromDate formats YYYY-MM-DD');
  assert(typeof todayDateStr() === 'string', 'todayDateStr returns string');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(todayDateStr()), 'todayDateStr matches YYYY-MM-DD');

  const anchor = forecastAnchorMs({ plan_start: '2026-07-04T08:00:00+00:00' });
  assert(Number.isFinite(anchor), 'forecastAnchorMs returns finite ms');
  assert(
    new Date(anchor).toISOString().startsWith('2026-07-04T08:00:00'),
    'forecastAnchorMs uses plan_start',
  );

  console.log('utils harness: ok');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
