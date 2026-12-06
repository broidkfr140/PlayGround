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
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:3002?nolock=1' + (process.env.QS || ''), { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1500);
await page.click('#startBtn', { timeout: 20000 });
await page.waitForTimeout(1500);
// sample center pixel brightness of canvas via screenshot buffers
for (let i = 0; i < 12; i++) {
  await page.waitForTimeout(350);
  const buf = await page.screenshot({ type: 'jpeg', quality: 50 });
  const avg = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    const gl = c.getContext('webgl2');
    const px = new Uint8Array(4);
    gl.readPixels(c.width / 2 | 0, c.height / 2 | 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return Array.from(px);
  });
  // also check drawn canvas via 2d copy is not possible; screenshot saved only when dark
  console.log(i, 'centerpixel', avg);
  if (i < 3) await page.screenshot({ path: `screenshots/int-${process.env.TAG || 'x'}-${i}.jpg`, type: 'jpeg', quality: 60 });
}
await browser.close();
