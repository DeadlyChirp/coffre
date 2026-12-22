// Head's own proof, independent of the builder's tests: a canary document on the LIVE site, every request recorded.
import { createRequire } from 'node:module';
const require = createRequire('le-goulot/package.json');
const { chromium } = require('@playwright/test');
const out = process.argv[2];
const CANARY = 'ZEBULON-CANARI-7731';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const reqs = []; const logs = []; const t0 = Date.now(); const t = () => ((Date.now() - t0) / 1000).toFixed(1);
ctx.on('request', r => reqs.push({ t: t(), m: r.method(), u: r.url(), body: r.postData() || '', h: JSON.stringify(r.headers()) }));
ctx.on('requestfailed', r => reqs.push({ t: t(), m: 'FAILED ' + (r.failure()?.errorText), u: r.url(), body: r.postData() || '', h: '' }));
page.on('websocket', w => reqs.push({ t: t(), m: 'WS', u: w.url(), body: '', h: '' }));
page.on('console', m => logs.push(`${t()} ${m.type()} ${m.text().slice(0, 200)}`));
page.on('pageerror', e => logs.push(`${t()} PAGEERROR ${e.message}`));
await page.goto('https://coffre.longtang.workers.dev/', { waitUntil: 'load' });
await page.waitForTimeout(500);
const salle = () => page.frames().find(f => f.url().includes('/salle'));
await page.waitForFunction(() => true);
for (let i = 0; i < 120; i++) { const tx = await salle()?.locator('body').innerText().catch(() => ''); if (/Débranchez/.test(tx || '')) break; await page.waitForTimeout(500); }
console.log('ready at', t(), 'requests so far', reqs.length);
await page.screenshot({ path: out + '/p1.png' });
const f = salle();
console.log('buttons', JSON.stringify(await f.locator('button, [role=button], a, textarea, input').evaluateAll(els => els.map(e => [e.tagName, e.getAttribute('aria-label') || e.textContent.trim().slice(0, 50), e.type || '', !!e.offsetParent]))));
const before = reqs.length;
await page.keyboard.press('Tab');
const plug = f.locator('button').first();
await f.getByRole('button', { name: /Débrancher/ }).press('Enter');
await page.waitForTimeout(12000);
await page.screenshot({ path: out + '/p2.png' });
console.log('after cut:', (await f.locator('body').innerText()).slice(0, 1500));
console.log('buttons', JSON.stringify(await f.locator('button, [role=button], a, textarea, input').evaluateAll(els => els.map(e => [e.tagName, e.getAttribute('aria-label') || e.textContent.trim().slice(0, 50), e.type || '', !!e.offsetParent]))));
console.log('requests after the cut', JSON.stringify(reqs.slice(before).map(r => [r.t, r.m, r.u.slice(0, 160), r.body.slice(0, 60)])));
const own = f.getByText(/^\s*(Mettre )?mon texte/i).first(); await own.click(); await page.waitForTimeout(600);
const n0 = reqs.length;
await f.locator('textarea').first().fill(`Bonjour, je suis ${CANARY} et mon collègue Jean-Baptiste Lefèvre habite 4 allée des Mimosas, 13008 Marseille. Mon NIR est 1 85 05 78 006 084 91.`);
await page.screenshot({ path: out + '/p3.png' });
const go = f.locator('button').filter({ hasText: /Masquer ce texte/i }); console.log('go candidates', await go.allInnerTexts());
for (const x of await go.all()) if (await x.isVisible()) { await x.click(); break; }
await page.waitForTimeout(8000);
await page.screenshot({ path: out + '/p4.png' });
// Try to leak from inside the frame ourselves, with several channels.
const tries = await f.evaluate(async (c) => {
  const r = {}; const base = 'https://coffre.longtang.workers.dev/temoin.txt?x=' + c;
  const go = async (n, fn) => { try { r[n] = String(await fn()); } catch (e) { r[n] = 'blocked: ' + e.name; } };
  await go('fetch', async () => (await fetch(base)).status);
  await go('beacon', () => navigator.sendBeacon(base, c));
  await go('ws', () => new Promise((ok, no) => { const w = new WebSocket('wss://coffre.longtang.workers.dev/?x=' + c); w.onopen = () => ok('open'); w.onerror = () => no(new Error('ws')); }));
  await go('img', () => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok('loaded'); i.onerror = () => no(new Error('img')); i.src = base; }));
  await go('css', () => new Promise(ok => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = base; l.onload = () => ok('loaded'); l.onerror = () => ok('blocked'); document.head.append(l); }));
  await go('prefetch', () => new Promise(ok => { const l = document.createElement('link'); l.rel = 'prefetch'; l.href = base; l.onload = () => ok('loaded'); l.onerror = () => ok('blocked'); document.head.append(l); setTimeout(() => ok('no event'), 1500); }));
  await go('script', () => new Promise(ok => { const l = document.createElement('script'); l.src = base; l.onload = () => ok('loaded'); l.onerror = () => ok('blocked'); document.head.append(l); }));
  await go('worker', async () => { const w = new Worker(URL.createObjectURL(new Blob([`fetch(${JSON.stringify(base + '-w')}).then(r=>postMessage('sent '+r.status),e=>postMessage('blocked: '+e.name))`]))); return new Promise(ok => { w.onmessage = e => ok(e.data); w.onerror = () => ok('worker error'); }); });
  await go('rtc', () => typeof RTCPeerConnection);
  await go('open', () => window.open(base) ? 'opened' : 'blocked');
  await go('storage', () => { localStorage.setItem('a', c); return 'written'; });
  return r;
}, CANARY);
console.log('own leak attempts', JSON.stringify(tries, null, 1));
// self navigation of the frame, last because it destroys it
await f.evaluate(c => { location.href = 'https://coffre.longtang.workers.dev/temoin.txt?nav=' + c; }, CANARY).catch(e => console.log('nav', e.message.slice(0, 80)));
await page.waitForTimeout(2500);
const leaked = reqs.filter(r => (r.u + r.body + r.h).includes('CANARI'));
console.log('requests since own text', JSON.stringify(reqs.slice(n0).map(r => [r.t, r.m, r.u.slice(0, 140)])));
console.log('requests carrying the canary', leaked.length, JSON.stringify(leaked.map(r => [r.m, r.u.slice(0, 140)])));
console.log('console', logs.slice(0, 30).join('\n'));
await b.close();
