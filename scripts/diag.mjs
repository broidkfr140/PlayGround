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
page.on('console', (m) => { if (m.type() === 'error') console.log('ERR', m.text().slice(0, 200)); });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:3002' + (process.env.QS || ''), { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1200);
const stat = () => page.evaluate(() => {
  const r = window.__poolrooms;
  return {
    cam: r?.camera.position.toArray().map(n => +n.toFixed(2)),
    rot: r?.camera.rotation.toArray().slice(0, 3).map(n => +n.toFixed(2)),
    yaw: r?.yaw, pitch: r?.pitch,
    started: document.body.className,
    pointerLock: document.pointerLockElement?.id || null,
    canvas: [document.querySelector('canvas').width, document.querySelector('canvas').height],
    frame: r?.renderer.info.render.frame,
  };
});
console.log('before', await stat());
await page.screenshot({ path: 'screenshots/diag-before.jpg', type: 'jpeg', quality: 75 });
await page.click('#startBtn', { timeout: 20000 });
console.log('clicked');
await page.waitForTimeout(1200);
console.log('after1', await stat());
await page.screenshot({ path: 'screenshots/diag-after1.jpg', type: 'jpeg', quality: 75 });
await page.waitForTimeout(2500);
console.log('after2', await stat());
await page.screenshot({ path: 'screenshots/diag-after2.jpg', type: 'jpeg', quality: 75 });
if (await page.evaluate(() => !!document.pointerLockElement)) {
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForTimeout(500);
  console.log('unlocked', await stat());
  await page.screenshot({ path: 'screenshots/diag-unlocked.jpg', type: 'jpeg', quality: 75 });
}
await browser.close();
