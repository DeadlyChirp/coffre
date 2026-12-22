// Takes the screenshots used to review the page. Usage: node scripts/shots.mjs <output folder> [375,1280]
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { serve } from './serve.mjs';

const [dir = '.cache/shots', widths = '375,1280', lang = 'fr'] = process.argv.slice(2);
await mkdir(dir, { recursive: true });
const server = await serve('dist', 5183);
const browser = await chromium.launch();
const url = `http://127.0.0.1:5183/${lang === 'en' ? '?lang=en' : ''}`;
for (const width of widths.split(',').map(Number)) {
  const height = width < 900 ? 812 : 800;
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: width < 900 });
  page.on('console', (m) => m.type() === 'error' && !/Content Security/.test(m.text()) && console.log('console', m.text()));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  const shot = (name, o = {}) => page.screenshot({ path: `${dir}/${width}-${name}.png`, ...o });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: 14e6, uploadThroughput: 1e6 });
  await page.goto(url);
  await page.waitForTimeout(1300);
  await shot('1-loading');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const frame = page.frames().find((f) => f.url().includes('/salle/'));
  await frame.waitForSelector('body[data-phase="ready"]', { timeout: 60000 });
  await page.waitForTimeout(900);
  await shot('2-ready');
  const box = await frame.locator('#plug').boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + 50;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 4, y - 34, { steps: 4 });
  await shot('3-tug');
  await page.mouse.move(x + 14, y - 80, { steps: 4 });
  await page.mouse.up();
  const t0 = Date.now();
  for (const at of [120, 420, 760, 1200, 1700, 2300, 3200]) {
    await page.waitForTimeout(Math.max(0, at - (Date.now() - t0)));
    const real = Date.now() - t0;
    await shot(`4-after-${String(at).padStart(4, '0')}`);
    console.log(width, 'asked', at, 'taken at', real);
  }
  await frame.waitForSelector('#after:not([hidden])', { state: 'attached', timeout: 60000 });
  await page.waitForTimeout(500);
  await shot('5-done');
  await frame.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(200);
  await shot('6-top');
  await frame.locator('.item').nth(4).click();
  await page.waitForTimeout(150);
  await shot('7-why');
  await page.keyboard.press('Escape');
  await frame.locator('#sample-answer').click();
  const full = await frame.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width, height: full });
  await page.waitForTimeout(400);
  await shot('8-full');
  await page.close();
}
await browser.close();
server.closeAllConnections();
server.close();
