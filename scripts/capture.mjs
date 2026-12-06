import { createRequire } from 'node:module';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const runtime = process.env.OMGITHUB_PLAYWRIGHT_DIR
  || join(process.env.HOME, '.local/share/omgithub-playwright');
const require = createRequire(join(runtime, 'package.json'));
const { chromium } = require('playwright');

const url = process.env.CAPTURE_URL;
const output = process.env.CAPTURE_DIR;
if (!url || !output) {
  console.error('[capture] CAPTURE_URL and CAPTURE_DIR are required');
  process.exit(1);
}

const configPath = join(runtime, process.platform === 'darwin' ? 'metal.json' : 'linux.json');
const config = JSON.parse(readFileSync(configPath, 'utf8'));
if (process.platform === 'linux' && !process.env.DISPLAY) {
  process.env.DISPLAY = ':' + readFileSync(join(runtime, 'display'), 'utf8').trim();
}

const views = [
  { name: 'desktop', width: 1440, height: 900, mobile: false },
  { name: 'mobile', width: 390, height: 844, mobile: true },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function step(label, fn, { transient = false } = {}) {
  const started = performance.now();
  try {
    const result = await fn();
    console.log(`[capture] ${label}: ${(performance.now() - started).toFixed(1)}ms`);
    return result;
  } catch (error) {
    const elapsed = (performance.now() - started).toFixed(1);
    console.error(`[capture] ${label} failed after ${elapsed}ms: ${error?.message || error}`);
    if (transient && !error.exitCode) error.exitCode = 75;
    throw error;
  }
}

function transient(error) {
  if (!error.exitCode) error.exitCode = 75;
  return error;
}

function rerenderFailure(message) {
  return Object.assign(new Error(message), { exitCode: 1 });
}

function httpFailure(response) {
  const status = response?.status();
  const retryable = !response || status === 408 || status === 429 || status >= 500;
  return Object.assign(new Error(`HTTP ${status ?? 'no response'} loading preview`), {
    exitCode: retryable ? 75 : 1,
  });
}

function ensureRendered(name, file) {
  const size = statSync(file).size;
  console.log(`[capture] ${name} screenshot: ${file} (${size} bytes)`);
  // A blank software-WebGL frame compresses to only a few KB. The real scene
  // always carries enough detail to clear this bar at both target sizes.
  if (size < 12000) throw rerenderFailure(`${name} screenshot is suspiciously small (${size} bytes); frame did not render`);
}

async function waitForGame(page) {
  await step('wait for page fonts', () =>
    page.waitForFunction(() => document.fonts?.status === 'loaded', null, { timeout: 20000 }));

  await step('wait for app bootstrap', () =>
    page.waitForFunction(() => Boolean(window.__poolrooms?.renderer && window.__poolrooms?.scene), null, { timeout: 30000 }));

  await step('wait for initial render', () =>
    page.waitForFunction(() => {
      const loading = document.getElementById('loading');
      const frame = window.__poolrooms?.renderer?.info?.render?.frame ?? 0;
      return frame > 5 && (!loading || loading.classList.contains('gone'));
    }, null, { timeout: 30000 }));

  await step('freeze intro animation', () =>
    page.addStyleTag({
      content: '*,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;transition-duration:.001s!important;transition-delay:0s!important;}',
    }));
}

async function startGame(page, name) {
  const button = page.locator('#startBtn');
  await step(`wait for start control (${name})`, () => button.waitFor({ state: 'visible', timeout: 20000 }));
  await step(`start game (${name})`, () => button.click({ force: true, timeout: 15000, noWaitAfter: true }));
  await step(`wait for gameplay (${name})`, () =>
    page.waitForFunction(() => document.body.classList.contains('started'), null, { timeout: 15000 }));
  await step(`wait for intro exit (${name})`, () =>
    page.waitForFunction(() => {
      const intro = document.getElementById('intro');
      if (!intro) return true;
      return intro.classList.contains('hidden') && getComputedStyle(intro).visibility === 'hidden';
    }, null, { timeout: 15000 }));

  const before = await page.evaluate(() => window.__poolrooms.renderer.info.render.frame);
  await step(`wait for gameplay frames (${name})`, () =>
    page.waitForFunction((frame) => window.__poolrooms.renderer.info.render.frame > frame + 12, before, { timeout: 20000 }));
  await sleep(700);
}

let browser;
let exitCode = 0;
const failures = [];

try {
  console.log(`[capture] url=${url} directory=${output}`);

  browser = await step('launch browser', () =>
    chromium.launch({ ...config.browser.launchOptions, timeout: 30000 }), { transient: true });

  for (const view of views) {
    const pageFailures = [];
    const context = await step(`create ${view.name} context`, () =>
      browser.newContext({
        viewport: { width: view.width, height: view.height },
        deviceScaleFactor: 1,
        isMobile: view.mobile,
        hasTouch: view.mobile,
      }), { transient: true });

    const page = await step(`open ${view.name} page`, () => context.newPage(), { transient: true });
    page.setDefaultTimeout(45000);
    page.setDefaultNavigationTimeout(45000);
    page.on('pageerror', (error) => {
      console.error(`[capture] ${view.name} page error: ${error.message}`);
      pageFailures.push(error.message);
    });
    page.on('response', (response) => {
      if (response.status() < 400) return;
      try {
        if (new URL(response.url()).origin === new URL(url).origin) {
          const message = `HTTP ${response.status()}: ${response.url()}`;
          console.error(`[capture] ${view.name} ${message}`);
          pageFailures.push(message);
        }
      } catch { /* non-URL response */ }
    });

    const response = await step(`navigate ${view.name}`, () =>
      page.goto(url, { waitUntil: 'load', timeout: 45000 }).catch((error) => { throw transient(error); }), { transient: true });
    if (url.startsWith('http') && (!response || !response.ok())) throw httpFailure(response);

    await waitForGame(page);
    await startGame(page, view.name);

    const target = join(output, `final-${view.name}.png`);
    await step(`screenshot ${view.name}`, () =>
      page.screenshot({ path: target, type: 'png', timeout: 30000 }).catch((error) => {
        if (!browser.isConnected() || error.name === 'TimeoutError') throw transient(error);
        throw error;
      }), { transient: true });
    ensureRendered(view.name, target);

    if (pageFailures.length) {
      failures.push(...pageFailures.map((message) => `${view.name}: ${message}`));
    }
    await step(`close ${view.name} context`, () => context.close(), { transient: true });
  }

  if (failures.length) throw rerenderFailure(`Published build reported failures: ${failures.join('; ')}`);
} catch (error) {
  console.error(error?.stack || error);
  exitCode = error?.exitCode === 75 ? 75 : 1;
} finally {
  if (browser) {
    try {
      await step('close browser', () => browser.close());
    } catch (error) {
      console.error(error?.message || error);
      if (!exitCode) exitCode = 75;
    }
  }
}

console.log(`[capture] exiting ${exitCode}`);
process.exit(exitCode);
