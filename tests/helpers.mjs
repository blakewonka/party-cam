// Shared browser setup; needs `npm run build` first. Test files run in parallel, each with its own browser and server.
import { after, before } from 'node:test';
import assert from 'node:assert/strict';
import jsqr from 'jsqr';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
/** The party most tests use. */
export const party = { code: '', name: 'Test party' };
let server, app, dataDir, url, browser;

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'party-cam-'));
  app = createApp({ dataDir, distDir: fileURLToPath(new URL('../dist', import.meta.url)) });
  server = createServer(app.handler);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  url = `http://localhost:${server.address().port}/`;
  Object.assign(party, await newParty());
  browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=device-count=2'],
  });
});
after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
  app?.close();
  rmSync(dataDir, { recursive: true });
});

const defaults = { name: 'Test party', date: '', welcome: '', allowVideo: true, maxBytes: 5e9, endsAt: null, open: true };
/** Sends one organizer request, past the page. */
export async function manage(method, path, body) {
  const res = await fetch(`${url}api/organizer/parties${path}`, { method, body: body && JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${path}: ${res.status}`);
  return res.status === 204 ? null : res.json();
}
export const newParty = async (change) => ({ ...defaults, ...change, ...await manage('POST', '', { ...defaults, ...change }) });

/** The dashboard in its own browser session. */
export async function openHost(t, { at = party, path = `host-dashboard/${at.code}`, ...options } = {}) {
  const context = await browser.newContext(options);
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(url + path);
  return page;
}
/** Any address, in a phone-sized browser of its own with a camera. */
export async function openPage(t, address) {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(address);
  return page;
}
/** The organizer's page, the same way. */
export const openOrganizer = (t, options) => openHost(t, { path: 'organizer', ...options });

// Opens the app on a phone-sized screen; `init` runs in the page before the app does.
export async function open(t, { init, start = true, name = '', at = party, viewport = { width: 393, height: 852 }, ...options } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: true, ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  // Record every stream so tests can check that cameras are released.
  await page.addInitScript(() => {
    window.streams = [];
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await real(c);
      window.streams.push({ constraints: c, track: s.getVideoTracks()[0] });
      return s;
    };
  });
  if (init) await page.addInitScript(init);
  await page.goto(`${url}camera/${at.code}`);
  if (start) {
    const button = page.getByRole('button', { name: 'Start camera' });
    const live = page.locator('body[data-camera="live"]');
    await button.or(live).first().waitFor();
    if (await button.isVisible()) {
      await page.getByLabel(/your name/i).fill(name);
      await button.click();
    }
    await live.waitFor();
  }
  return page;
}
export const mode = (page, name) => page.getByRole('radio', { name });
export const btn = (page, name) => page.getByRole('button', { name, exact: true });
export async function shoot(page, n = 1) {
  for (let i = 0; i < n; i++) {
    const before = Number(await page.locator('body').getAttribute('data-photos'));
    await btn(page, 'Take photo').click();
    await page.locator(`body[data-photos="${before + 1}"]`).waitFor();
  }
}
// Real touch input: fingers move from `from` to `to` pixels either side of the preview's centre.
export async function pinch(page, from, to, fingers = 2) {
  const box = await page.locator('#preview').boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const at = (d) => [{ x: x - d, y, id: 0 }, { x: x + d, y, id: 1 }].slice(0, fingers);
  const cdp = await page.context().newCDPSession(page);
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', at(from));
  for (let i = 1; i <= 10; i++) await send('touchMove', at(from + (to - from) * i / 10));
  await send('touchEnd', []);
  await cdp.detach();
}
// Mean colour and size of the newest saved photo.
export const newest = (page) => page.evaluate(async () => {
  const db = await new Promise((ok) => { const r = indexedDB.open('party-cam'); r.onsuccess = () => ok(r.result); });
  const all = await new Promise((ok) => { const r = db.transaction('photos').objectStore('photos').getAll(); r.onsuccess = () => ok(r.result); });
  db.close();
  const p = all.sort((a, b) => b.createdAt - a.createdAt)[0];
  const bmp = await createImageBitmap(p.blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
  c.drawImage(bmp, 0, 0);
  const d = c.getImageData(0, 0, bmp.width, bmp.height).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
  const [r, g, b] = sum.map((v) => v / (d.length / 4));
  return { width: bmp.width, height: bmp.height, r, g, b, facing: p.facing, type: p.blob.type };
});

const jsQR = jsqr.default ?? jsqr; // the package predates modules
/** What a phone would read from a picture, or from a part of the page. */
export async function scan(target, page = target.page()) {
  const image = (Buffer.isBuffer(target) ? target : await target.screenshot()).toString('base64');
  // A few sizes, like a phone coming closer.
  for (const size of [1200, 600, 420, 300, 240]) {
    const { pixels, width, height } = await page.evaluate(async ([base64, size]) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]));
      const scale = Math.min(1, size / bitmap.width), width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
      const context = new OffscreenCanvas(width, height).getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, width, height);
      const { data } = context.getImageData(0, 0, width, height);
      let pixels = '';
      for (let i = 0; i < data.length; i += 32768) pixels += String.fromCharCode(...data.subarray(i, i + 32768));
      return { pixels: btoa(pixels), width, height };
    }, [image, size]);
    const found = jsQR(new Uint8ClampedArray(Buffer.from(pixels, 'base64')), width, height)?.data;
    if (found) return found;
  }
}
