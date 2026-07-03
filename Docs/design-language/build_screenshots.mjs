#!/usr/bin/env node
/**
 * build_screenshots.mjs — render VECTOR mockups to PNG for design QA.
 *
 * Requires: npm install puppeteer (or npx puppeteer available)
 * Run from repo root:
 *   node Docs/design-language/build_screenshots.mjs
 *
 * Output: Docs/design-language/shots/<name>-desktop.png (1280×900)
 *         Docs/design-language/shots/<name>-mobile.png  (390×844) where listed
 */

import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOCKUPS = path.join(__dirname, 'mockups');
const SHOTS = path.join(__dirname, 'shots');

const PAGES = [
  { file: 'foundations.html', name: 'foundations', mobile: false },
  { file: 'overview.html', name: 'overview', mobile: true },
  { file: 'overview-idle.html', name: 'overview-idle', mobile: false },
  { file: 'overview-unplugged.html', name: 'overview-unplugged', mobile: false },
  { file: 'overview-advisory.html', name: 'overview-advisory', mobile: false },
  { file: 'price-forecast.html', name: 'price-forecast', mobile: false },
  { file: 'schedule.html', name: 'schedule', mobile: false },
  { file: 'tuning.html', name: 'tuning', mobile: false },
  { file: 'configuration.html', name: 'configuration', mobile: false },
];

async function loadPuppeteer() {
  try {
    const require = createRequire(import.meta.url);
    return require('puppeteer');
  } catch {
    const mod = await import('puppeteer');
    return mod.default ?? mod;
  }
}

async function shot(browser, file, outPath, width, height) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 2 });
  const url = pathToFileURL(path.join(MOCKUPS, file)).href;
  await page.goto(url, { waitUntil: 'networkidle0', timeout: 30000 });
  await page.evaluate(() => document.fonts?.ready);
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: outPath, fullPage: true });
  await page.close();
  console.log('wrote', path.relative(process.cwd(), outPath));
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  let puppeteer;
  try {
    puppeteer = await loadPuppeteer();
  } catch (e) {
    console.error('Puppeteer not installed. Run: npm install puppeteer');
    console.error(e.message);
    process.exit(1);
  }

  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    for (const { file, name, mobile } of PAGES) {
      await shot(browser, file, path.join(SHOTS, `${name}-desktop.png`), 1280, 900);
      if (mobile) {
        await shot(browser, file, path.join(SHOTS, `${name}-mobile.png`), 390, 844);
      }
    }
  } finally {
    await browser.close();
  }
  console.log('screenshots: ok');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
