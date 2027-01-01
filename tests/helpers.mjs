// Shared browser setup; needs `npm run build` first. Test files run in parallel, each with its own browser and server.
import { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
export const PASSWORD = 'test-password';
let server, app, dataDir, url, browser;

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'party-cam-'));
  app = createApp({ dataDir, password: PASSWORD, distDir: fileURLToPath(new URL('../dist', import.meta.url)) });
  server = createServer(app.handler);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  url = `http://localhost:${server.address().port}/`;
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

/** The dashboard in its own browser session, logged in unless `password` is null. */
export async function openHost(t, { password = PASSWORD, ...options } = {}) {
  const context = await browser.newContext(options);
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(`${url}host-dashboard`);
  if (password !== null) {
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Log in' }).click();
  }
  return page;
}

// Opens the app on a phone-sized screen; `init` runs in the page before the app does.
export async function open(t, { init, start = true, name = '', viewport = { width: 393, height: 852 }, ...options } = {}) {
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
  await page.goto(`${url}camera/`);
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
