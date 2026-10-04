/**
 * Mobile panel scrollport: a fast programmatic scroll lands on the true
 * top and the true bottom.
 *
 * The shell used to be min-height: 100vh and height: 100dvh. The large
 * viewport won, so the shell was taller than the visible panel slot and
 * the ancestor kept the leftover inset. A fling ends on the shell; that
 * inset stayed out of reach until a second, slow drag.
 *
 * Run: node tests/panel_scroll.harness.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assert } from './harness/assert.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WWW = join(ROOT, 'custom_components/charging_assistant/www');

const css = readFileSync(join(WWW, 'css/industrial.css'), 'utf8');
const panel = readFileSync(join(WWW, 'charging-assistant-panel.js'), 'utf8');
const constants = readFileSync(
  join(ROOT, 'custom_components/charging_assistant/const.py'),
  'utf8',
);
const init = readFileSync(
  join(ROOT, 'custom_components/charging_assistant/__init__.py'),
  'utf8',
);

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

function blockAt(text, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(openIndex + 1, i);
    }
  }
  throw new Error('unclosed block');
}

function mediaBlock(text, header) {
  const start = text.indexOf(header);
  assert(start >= 0, `missing ${header}`);
  return blockAt(text, text.indexOf('{', start));
}

function ruleBody(block, selector) {
  let depth = 0;
  for (let i = 0; i < block.length; i += 1) {
    if (block[i] !== '{') continue;
    if (depth === 0) {
      const head = block.slice(0, i);
      const prev = head.lastIndexOf('}');
      const sel = head.slice(prev + 1).trim();
      if (sel === selector) return blockAt(block, i);
    }
    depth += 1;
    const inner = blockAt(block, i);
    i += inner.length + 1;
    depth -= 1;
  }
  return null;
}

function declarations(body) {
  const out = {};
  for (const part of body.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}

function lengthPx(token, metrics) {
  if (token === '0') return 0;
  if (token === '100svh') return metrics.small;
  if (token === '100dvh') return metrics.dynamic;
  if (token === '100vh' || token === '100lvh') return metrics.large;
  if (token === '100%') return metrics.slot;
  throw new Error(`unsupported length ${token}`);
}

/** Used border-box height after the base min-height: 100vh cascade. */
function usedShellHeight(shellDecls, metrics) {
  const specified = lengthPx(shellDecls.height, metrics);
  const minToken = shellDecls['min-height'];
  const minPx = minToken == null ? metrics.large : lengthPx(minToken, metrics);
  let used = Math.max(specified, minPx);
  if (shellDecls['max-height']) {
    used = Math.min(used, lengthPx(shellDecls['max-height'], metrics));
  }
  return used;
}

/** Browser clamp for a fast programmatic scroll (scrollTop = ±huge). */
function restingScrollTop(requested, scrollHeight, clientHeight) {
  const max = Math.max(0, scrollHeight - clientHeight);
  if (requested < 0) return 0;
  if (requested > max) return max;
  return requested;
}

const clean = stripComments(css);
const mobile = mediaBlock(clean, '@media (max-width: 768px)');
const shellBody = ruleBody(mobile, '.shell');
const hostBody = ruleBody(mobile, ':host');
assert(shellBody, 'mobile .shell rule missing');
assert(hostBody, 'mobile :host rule missing');

const shell = declarations(shellBody);
const host = declarations(hostBody);

assert(shell.height === '100svh', 'mobile shell must use the stable small viewport');
assert(shell['min-height'] === '0', 'mobile shell must cancel min-height: 100vh');
assert(shell['max-height'] === '100svh', 'mobile shell must not grow past the small viewport');
assert(shell['overflow-y'] === 'auto', 'shell stays the scroll container for the sticky top bar');
assert(
  shell['overscroll-behavior-y'] === 'contain',
  'a fling must stay on the shell through its own end',
);
assert(!shellBody.includes('100dvh'), 'dynamic viewport height aborts a fling');
assert(!shellBody.includes('100vh'), 'large viewport height leaves an ancestor inset');
assert(!shellBody.includes('-webkit-overflow-scrolling'), 'legacy momentum layer stops short');
assert(!css.includes('scroll-snap'), 'scroll-snap must not stop short of the page ends');

assert(host.display === 'block', 'panel host must be a block so the slot height applies');
assert(host.height === '100svh', 'panel host must match the shell');
assert(host['max-height'] === '100svh', 'panel host must not stick out of the visible slot');
assert(host.overflow === 'hidden', 'panel host must not be a second vertical scroller');

const topBar = declarations(ruleBody(mobile, '#top-bar'));
assert(topBar.position === 'sticky', 'sticky top bar stays on the shell scrollport');

const prelude = clean.slice(0, clean.indexOf('@media'));
const baseShell = declarations(ruleBody(prelude, '.shell'));
assert(baseShell['min-height'] === '100vh', 'desktop shell sizing stays in place');

// URL bar showing (dvh === svh) and hidden (dvh grows, svh does not).
const viewports = [
  { name: 'url bar shown', large: 780, small: 700, dynamic: 700, slot: 700 },
  { name: 'url bar hidden', large: 780, small: 700, dynamic: 780, slot: 780 },
];

for (const metrics of viewports) {
  const shellHeight = usedShellHeight(shell, metrics);
  const ancestorInset = Math.max(0, shellHeight - metrics.slot);
  assert(
    ancestorInset === 0,
    `${metrics.name}: shell is ${ancestorInset}px past the visible slot`,
  );

  const scrollHeight = shellHeight + 2400;
  const bottom = restingScrollTop(1e15, scrollHeight, shellHeight);
  const top = restingScrollTop(-1e15, scrollHeight, shellHeight);
  assert(
    bottom === scrollHeight - shellHeight,
    `${metrics.name}: fast scroll must land on the true bottom`,
  );
  assert(top === 0, `${metrics.name}: fast scroll must land on the true top`);
}

// The previous cascade (height: 100dvh, base min-height: 100vh) left a tail.
const legacyShown = { large: 780, small: 700, dynamic: 700, slot: 700 };
const legacyHeight = Math.max(legacyShown.dynamic, legacyShown.large);
assert(
  legacyHeight - legacyShown.slot > 0,
  'previous 100vh/100dvh shell left an ancestor inset',
);

const pyVersion = constants.match(/PANEL_VERSION = "(\d+)"/);
const jsVersion = panel.match(/return '(\d+)';/);
assert(pyVersion && jsVersion, 'panel cache version must be set in const.py and the panel script');
assert(pyVersion[1] === jsVersion[1], 'panel script fallback must match const.py PANEL_VERSION');
assert(Number(pyVersion[1]) >= 42, 'panel cache version must be bumped for the scroll fix');
assert(
  panel.includes('industrial.css?v=${PANEL_VERSION}'),
  'panel stylesheet must be cache-busted with the panel version',
);
assert(
  init.includes('?v={PANEL_VERSION}'),
  'panel script asset query must be cache-busted with the panel version',
);

console.log('panel scroll harness: ok');
