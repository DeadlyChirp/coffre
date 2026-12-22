import { expect, test, type Frame, type Page } from '@playwright/test';
import type { Server } from 'node:http';
// @ts-expect-error plain JavaScript module, no types
import { serve } from '../scripts/serve.mjs';
import { LETTER } from '../src/content/letter.ts';
import { UP } from '../src/host/protocol.ts';

interface Hit {
  method: string;
  url: string;
  headers: object;
  body: string;
}
const PORT = 5182;
const HOME = `http://127.0.0.1:${PORT}/`;
let server: Server;
const hits: Hit[] = [];

test.beforeAll(async () => {
  server = await serve('dist', PORT, (h: Hit) => hits.push(h));
});
test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

/** Every message that goes up to the host, on the window or on a port, is written down. */
const SPY = () => {
  const up: unknown[] = [];
  Object.assign(window, { up });
  if (window !== window.top) return;
  addEventListener('message', (e) => up.push(e.data));
  const Real = MessageChannel;
  window.MessageChannel = class extends Real {
    constructor() {
      super();
      this.port1.addEventListener('message', (e) => up.push(e.data));
    }
  };
};

async function open(page: Page, path = '') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // The four attempts are meant to be refused: the browser reports each refusal as an error.
    if (m.type() === 'error' && !/Content Security Policy|Refused to|violates/i.test(m.text())) errors.push(m.text());
  });
  await page.addInitScript(SPY);
  await page.goto(HOME + path);
  const frame = page.frames().find((f) => f.url().includes('/salle/'))!;
  await frame.waitForSelector('body[data-phase="ready"]', { timeout: 60_000 });
  return { frame, errors };
}
const done = (frame: Frame) => frame.waitForSelector('#after:not([hidden])', { state: 'attached', timeout: 60_000 });
const plug = (frame: Frame) => frame.locator('#plug');
const masked = (frame: Frame) => frame.locator('#masked').evaluate((el) => el.textContent ?? '');

const SECRETS = ['Claire Morel', 'Morel', 'Tanneurs', 'VL-2026-48213', 'Karim', 'Benali', 'mai 2019', '2 84 05', 'FR76', '06 39 98', 'claire.morel', 'Lacroix', '04 65 71'];

test('pull the plug: four attempts refused by the browser, then the letter is masked', async ({ page }) => {
  const { frame, errors } = await open(page);
  const box = (await plug(frame).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 10, box.y - 60, { steps: 6 });
  await page.mouse.up();
  await done(frame);

  const directives = await frame.locator('#ways code').allTextContents();
  expect(directives).toEqual(['connect-src', 'connect-src', 'img-src', 'form-action']);
  expect(await frame.locator('#ways .through').count()).toBe(0);
  await expect(frame.locator('#control')).toContainText('200');
  await expect(frame.locator('#control')).toContainText('connect-src');

  const text = await masked(frame);
  for (const secret of SECRETS) expect(text, secret).not.toContain(secret);
  expect(text).toContain('268\u00a0€');
  expect(errors).toEqual([]);
});

test('after the cut no request leaves, and a canary never appears anywhere', async ({ page }) => {
  const { frame } = await open(page);
  await plug(frame).focus();
  await page.keyboard.press('Enter');
  await done(frame);
  await page.waitForTimeout(300);

  const canary = 'Zorglub Canarival';
  const before = hits.length;
  // The four attempts run again with this text: the browser announces them, then refuses them. None may get an answer.
  const answered: string[] = [];
  page.on('response', (r) => {
    if (!r.url().startsWith('blob:') && !r.url().startsWith('data:')) answered.push(r.url());
  });
  await frame.locator('#own').fill(`Bonjour,\nM. ${canary} habite 12 rue des Lilas, 69999 Valmont.\nSon numéro : 06 39 98 00 11.`);
  await frame.locator('#own-go').click();
  await expect.poll(() => masked(frame)).toContain('[TELEPHONE_1]');
  await done(frame);
  await frame.locator('#answer').fill('Bonjour [PERSONNE_1]');
  await expect(frame.locator('#restored')).toHaveText(`Bonjour ${canary}`);
  await page.waitForTimeout(500);

  expect(await masked(frame)).not.toContain('Canarival');
  expect(answered).toEqual([]);
  await expect(frame.locator('#proof-title')).toContainText('avec votre texte dedans');
  expect(await frame.locator('#ways code').allTextContents()).toEqual(['connect-src', 'connect-src', 'img-src', 'form-action']);
  await expect(frame.locator('#big')).toHaveText(/^\d+ éléments masqués\. Relisez\.$/);
  await expect(frame.locator('#scope')).toBeVisible();
  expect(hits.slice(before)).toEqual([]);
  expect(JSON.stringify(hits)).not.toMatch(/canarival|zorglub/i);
  // Nor did the sample letter reach the server during the four attempts.
  expect(decodeURIComponent(JSON.stringify(hits).replace(/%(?![\da-f]{2})/gi, '%25'))).not.toMatch(/Tanneurs|Benali/);
});

test('only four words can go up to the host, never a piece of the document', async ({ page }) => {
  const { frame } = await open(page);
  await frame.locator('#lang').click();
  await plug(frame).click();
  await done(frame);
  const up = await page.evaluate(() => (window as unknown as { up: unknown[] }).up);
  expect(up.length).toBeGreaterThan(0);
  for (const message of up) expect(UP as readonly unknown[]).toContain(message);
  const sent = JSON.stringify(up);
  for (let i = 0; i + 6 <= LETTER.length; i++) expect(sent.includes(LETTER.slice(i, i + 6))).toBe(false);
});

test('turning off the real network drops the cable and the page goes on', async ({ page, context }) => {
  const { frame } = await open(page);
  await context.setOffline(true);
  await done(frame);
  await expect(frame.locator('#big')).toHaveText('Lue et masquée, sans réseau.');
  expect(await masked(frame)).toContain('[PERSONNE_1]');
  await context.setOffline(false);
});

test('the frame stays shut: no script by URL, no worker, no navigation, no WebRTC', async ({ page }) => {
  const { frame } = await open(page);
  await plug(frame).click();
  await done(frame);
  const before = hits.length;
  const result = await frame.evaluate(async () => {
    const attempt = (make: (ok: () => void, ko: () => void) => void) =>
      new Promise<string>((r) => {
        make(() => r('ran'), () => r('refused'));
        setTimeout(() => r('refused'), 500);
      });
    const script = (src: string) =>
      attempt((ok, ko) => {
        const el = document.createElement('script');
        Object.assign(el, { src, onload: ok, onerror: ko });
        document.head.append(el);
      });
    const origin = new URL(document.URL).origin;
    return {
      own: await script(`${origin}/assets/x.js`),
      blob: await script(URL.createObjectURL(new Blob(['1'], { type: 'text/javascript' }))),
      beacon: navigator.sendBeacon(`${origin}/temoin.txt`, 'x') ? 'queued' : 'refused',
      rtc: typeof RTCPeerConnection,
      origin: self.origin,
    };
  });
  expect(result).toMatchObject({ own: 'refused', blob: 'refused', rtc: 'undefined', origin: 'null' });
  await frame.evaluate(() => void (location.href = `${document.URL}?fuite=1`)).catch(() => {});
  await page.waitForTimeout(500);
  expect(hits.slice(before)).toEqual([]);
});

test('before the cut the frame cannot leave its address either', async ({ page }) => {
  const { frame } = await open(page);
  const before = hits.length;
  await frame.evaluate(() => void (location.href = `${document.URL}?fuite=avant`)).catch(() => {});
  await page.waitForTimeout(700);
  expect(JSON.stringify(hits.slice(before))).not.toContain('fuite');
});

test('mask late, then paste an answer written for the first copy: the names are right', async ({ page }) => {
  const { frame } = await open(page);
  await plug(frame).click();
  await done(frame);
  const first = await masked(frame);
  await frame.locator('#word').fill('Valmont');
  await frame.locator('#word-go').click();
  await expect.poll(() => masked(frame)).toContain('Office du logement de [MASQUÉ_1]');
  expect((await masked(frame)).replaceAll('[MASQUÉ_1]', 'Valmont')).toBe(first);
  await frame.locator('#answer').fill('Bonjour [PERSONNE_1], [PERSONNE_2] doit appeler [PERSONNE_4] à [MASQUÉ_1].');
  await expect(frame.locator('#restored')).toHaveText('Bonjour Claire Morel, Karim Benali doit appeler Sophie Lacroix à Valmont.');
});

test('the author link belongs to the host page, not to the frame', async ({ page }) => {
  const { frame } = await open(page);
  const link = page.locator('header a');
  await expect(link).toHaveAttribute('href', 'https://portfolio.longtang.workers.dev');
  await expect(link).toHaveText('Thanh Long Tang');
  expect(await frame.locator('a[href^="http"]').count()).toBe(0);
});

test('files: a Word document and a PDF open after the cut', async ({ page }) => {
  const { frame } = await open(page);
  await plug(frame).click();
  await done(frame);
  const { zipSync, strToU8 } = await import('fflate');
  const xml = '<w:document><w:body><w:p><w:r><w:t>Madame Odile Garance,</w:t></w:r></w:p><w:p><w:r><w:t>Appelez le 06 39 98 10 20.</w:t></w:r></w:p></w:body></w:document>';
  await frame.locator('#file').setInputFiles({ name: 'a.docx', mimeType: '', buffer: Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) })) });
  await expect.poll(() => masked(frame), { timeout: 20_000 }).toBe('Madame [PERSONNE_1],\nAppelez le [TELEPHONE_1].');
  await done(frame);

  await frame.locator('#file').setInputFiles({ name: 'b.pdf', mimeType: 'application/pdf', buffer: pdf('Monsieur Basile Ormeau, IBAN FR76 3000 6000 0112 3456 7890 189') });
  await expect.poll(() => masked(frame), { timeout: 20_000 }).toContain('[IBAN_1]');
  expect(await masked(frame)).not.toContain('Ormeau');
  await done(frame);

  await frame.locator('#file').setInputFiles({ name: 'c.xyz', mimeType: '', buffer: Buffer.from('x') });
  await expect(frame.locator('#own-problem')).toContainText('Ce format');
});

test('a bar explains itself, a missed word can be masked, English works', async ({ page }) => {
  const { frame } = await open(page, '?lang=en');
  await expect(frame.locator('#big')).toHaveText('Unplug it.');
  await plug(frame).click();
  await done(frame);
  await frame.getByRole('button', { name: /social security/i }).click();
  await expect(frame.locator('#why-text')).toContainText('97');
  await frame.locator('#why-toggle').click();
  expect(await masked(frame)).toContain('2 84 05 69 999 001 17');
  await frame.locator('#word').fill('Valmont');
  await frame.locator('#word-go').click();
  await expect(frame.locator('#note')).toContainText('masked, 2 times');
  expect(await masked(frame)).not.toContain('Office du logement de Valmont');
});

for (const width of [375, 1280]) {
  test(`nothing scrolls or sticks out sideways at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    const { frame } = await open(page, width === 375 ? '' : '?lang=en');
    if (width > 900) {
      for (const _ of ['en', 'fr']) {
        const gap = await frame.evaluate(() => {
          const words = document.createRange();
          words.selectNodeContents(document.getElementById('big')!);
          return document.getElementById('sheet')!.getBoundingClientRect().left - words.getBoundingClientRect().right;
        });
        expect(gap).toBeGreaterThan(20);
        await frame.locator('#lang').click();
      }
    }
    await plug(frame).click();
    await done(frame);
    expect(await frame.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    // The page clips what sticks out, so each control is measured too.
    const out = await frame.evaluate(() => [...document.querySelectorAll('button, a, input, textarea, h1')].filter((e) => e.checkVisibility() && !(e as HTMLInputElement).matches('[type=file]')).filter((e) => { const b = e.getBoundingClientRect(); return b.left < 0 || b.right > innerWidth; }).map((e) => e.id || e.textContent));
    expect(out).toEqual([]);
    expect(await frame.locator('.scroll').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  });
}

/** Smallest PDF that holds one line of text. */
function pdf(line: string): Buffer {
  const stream = `BT /F1 10 Tf 40 700 Td (${line}) Tj ET`;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => {
    const pos = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return pos;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
