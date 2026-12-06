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
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:3002?nolock=1', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1500);
await page.click('#startBtn', { timeout: 20000 });
await page.waitForTimeout(1200);
const go = async (name, x, z, yaw, pitch = -0.03) => {
  await page.evaluate(({ x, z, yaw, pitch }) => {
    const r = window.__poolrooms;
    r.player.x = x; r.player.z = z;
    r.setView(yaw, pitch);
  }, { x, z, yaw, pitch });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `screenshots/view-${name}.jpg`, type: 'jpeg', quality: 78 });
  console.log('shot', name);
};
await go('start', 0, 11.4, 0.015);
await go('centerclose', 0, -4, 0);
await go('corridor', 0, -16.5, 0);
await go('backtoatrium', 0, -16.5, Math.PI);
await go('deep', 18.5, 0, -Math.PI / 2);
await go('pool', 3, 3.5, -0.5, -0.12);
console.log(await page.evaluate(() => {
  const r = window.__poolrooms;
  return { floor: r.player.floorY, depth: r.player.depth, camY: r.camera.position.y };
}));
await browser.close();
