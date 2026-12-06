import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const runtime = join(process.env.HOME, '.local/share/omgithub-playwright');
const require = createRequire(join(runtime, 'package.json'));
const { chromium } = require('playwright');
const config = JSON.parse(readFileSync(join(runtime, 'linux.json'), 'utf8'));
process.env.DISPLAY ||= ':' + readFileSync(join(runtime, 'display'), 'utf8').trim();
mkdirSync('screenshots', { recursive: true });

const browser = await chromium.launch({ ...config.browser.launchOptions, timeout: 30000 });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(30000);
page.on('console', (m) => { if (m.type() !== 'debug') console.log('CONSOLE', m.type(), m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
const t0 = Date.now();
const resp = await page.goto('http://localhost:3002' + (process.env.QS || ''), { waitUntil: 'load', timeout: 60000 });
console.log('loaded', resp.status(), Date.now() - t0, 'ms');
await page.waitForTimeout(800);
await page.screenshot({ path: 'screenshots/t0.jpg', type: 'jpeg', quality: 75 });
await page.click('#startBtn', { timeout: 15000 }).catch((e) => console.log('click failed', e.message));
console.log('clicked', Date.now() - t0, 'ms, lock=', await page.evaluate(() => document.pointerLockElement?.id || 'none'));
for (const wait of [1500, 3000, 5000]) {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `screenshots/t${Date.now() - t0}.jpg`, type: 'jpeg', quality: 75 });
}
console.log('stats', await page.evaluate(() => {
  const r = window.__poolrooms;
  const size = r?.renderer.getSize({ x: 0, y: 0 });
  return {
    pos: r && { x: r.player.x, y: r.player.camY, z: r.player.z, depth: r.player.depth },
    children: r?.scene.children.length,
    pixelRatio: r?.renderer.getPixelRatio(),
    size,
    camera: r?.camera.position.toArray(),
    waterVisible: r?.water.mesh.visible,
  };
}));
await page.screenshot({ path: 'screenshots/test.jpg', type: 'jpeg', quality: 82 });
console.log('done', Date.now() - t0);
await browser.close();
