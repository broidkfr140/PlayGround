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
const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
page.on('console', (m) => { if (m.type() === 'error') console.log('ERR', m.text().slice(0, 200)); });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.addInitScript(() => {
  window.__gl = { lost: 0, restored: 0 };
  addEventListener('webglcontextlost', () => { window.__gl.lost++; console.error('contextlost'); }, true);
  addEventListener('webglcontextrestored', () => { window.__gl.restored++; console.error('contextrestored'); }, true);
});
await page.goto('http://localhost:3002?nolock=1', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1500);
const stat = async (tag) => {
  const s = await page.evaluate(() => {
    const r = window.__poolrooms;
    return {
      x: +r.player.x.toFixed(1), z: +r.player.z.toFixed(1), camY: +r.camera.position.y.toFixed(2),
      frame: r.renderer.info.render.frame, gl: window.__gl,
      zone: document.querySelector('#location .loc-name')?.textContent,
      lock: !!document.pointerLockElement,
    };
  });
  console.log(tag, s);
  return s;
};
await page.screenshot({ path: 'screenshots/d3-intro.jpg', type: 'jpeg', quality: 65 });
await stat('intro');
await page.click('#startBtn', { timeout: 20000 });
await page.waitForTimeout(500);
await stat('start+0.5');
await page.screenshot({ path: 'screenshots/d3-s05.jpg', type: 'jpeg', quality: 65 });
await page.waitForTimeout(3500);
await stat('start+4');
await page.screenshot({ path: 'screenshots/d3-s4.jpg', type: 'jpeg', quality: 65 });
await page.setViewportSize({ width: 1000, height: 600 });
await page.waitForTimeout(1500);
await stat('resize');
await page.screenshot({ path: 'screenshots/d3-resize.jpg', type: 'jpeg', quality: 65 });
await page.evaluate(() => { const r = window.__poolrooms; r.player.x = 0; r.player.z = -16.5; r.setView(0, -0.03); });
await page.waitForTimeout(2500);
await stat('corridor');
await page.screenshot({ path: 'screenshots/d3-corridor.jpg', type: 'jpeg', quality: 65 });
await page.waitForTimeout(2500);
await stat('corridor2');
await page.screenshot({ path: 'screenshots/d3-corridor2.jpg', type: 'jpeg', quality: 65 });
await browser.close();
