import test from 'node:test';
import assert from 'node:assert/strict';
import { open, btn, mode } from './helpers.mjs';

async function film(page, ms = 1500) {
  await mode(page, 'VIDEO').click();
  await btn(page, 'Start recording').click();
  await btn(page, 'Stop recording').waitFor();
  await page.waitForTimeout(ms);
  await btn(page, 'Stop recording').click();
  await page.locator('body[data-photos="1"]').waitFor();
}

test('records a video with sound that plays in the gallery', async (t) => {
  const page = await open(t);
  await film(page);
  const saved = await page.evaluate(async () => {
    const db = await new Promise((ok) => { const r = indexedDB.open('party-cam'); r.onsuccess = () => ok(r.result); });
    const [v] = await new Promise((ok) => { const r = db.transaction('photos').objectStore('photos').getAll(); r.onsuccess = () => ok(r.result); });
    db.close();
    return { type: v.blob.type, size: v.blob.size, duration: v.duration, width: v.width, height: v.height };
  });
  assert.match(saved.type, /^video\//);
  assert.ok(saved.size > 5000 && saved.duration >= 1400, JSON.stringify(saved));
  assert.ok(Math.abs(saved.width / saved.height - 0.75) < 0.01);
  await btn(page, 'Open gallery').click();
  await page.locator('#grid button', { hasText: /^0:0[1-9]$/ }).click();
  await page.waitForFunction(() => document.querySelector('#viewer video')?.videoWidth > 0);
  await btn(page, 'Delete video').waitFor();
});

test('the video player has its own play, sound and position controls', async (t) => {
  const page = await open(t);
  await film(page, 3000);
  await btn(page, 'Open gallery').click();
  await page.locator('#grid button').click();
  const video = page.locator('#viewer video'), state = () => video.evaluate((v) => ({ paused: v.paused, time: v.currentTime, muted: v.muted, controls: v.controls }));
  await btn(page, 'Pause').click();
  await btn(page, 'Play').waitFor();
  assert.deepEqual({ ...(await state()), time: 0 }, { paused: true, time: 0, muted: false, controls: false });

  // Drag to about the middle, paused: it stays there.
  const bar = await page.locator('[data-scrubber]').boundingBox(), y = bar.y + bar.height / 2;
  await page.mouse.move(bar.x + 5, y);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2, y, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => { const v = document.querySelector('#viewer video'); return !v.seeking && v.currentTime > 1 && v.currentTime < 2.2; });
  assert.ok((await state()).paused);

  // Keyboard: the position moves, and the arrow keys don't leave the video.
  const before = (await state()).time;
  await page.getByRole('slider', { name: 'Position' }).press('ArrowLeft');
  await page.waitForFunction((was) => document.querySelector('#viewer video').currentTime < was, before);

  await btn(page, 'Mute').click();
  assert.ok((await state()).muted);
  await btn(page, 'Unmute').waitFor();

  // Tapping the picture plays; at the end it can be played again from the start.
  await video.click();
  await page.waitForFunction(() => document.querySelector('#viewer video').ended);
  await btn(page, 'Play').click();
  await btn(page, 'Pause').waitFor();
  assert.ok((await state()).time < 1.5);
});

test('other buttons are locked while recording and unlocked after', async (t) => {
  const page = await open(t);
  await mode(page, 'VIDEO').click();
  await btn(page, 'Start recording').click();
  await btn(page, 'Stop recording').waitFor();
  for (const id of ['#last', '#flip', '#timer', '#flash']) assert.ok(await page.locator(id).isDisabled(), id);
  await btn(page, 'Stop recording').click();
  await page.locator('body[data-photos="1"]').waitFor();
  assert.ok(await page.locator('#last').isEnabled());
});

test('without a microphone it records silently and says so', async (t) => {
  const page = await open(t, { init: () => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (c.audio) throw new DOMException('x', 'NotAllowedError');
      return real(c);
    };
  } });
  await film(page);
  await page.getByText(/without sound/i).waitFor();
});

test('leaving the page saves the video so far', async (t) => {
  const page = await open(t);
  await mode(page, 'VIDEO').click();
  await btn(page, 'Start recording').click();
  await btn(page, 'Stop recording').waitFor();
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.locator('body[data-photos="1"]').waitFor();
});

test('a recording the browser ends by itself is saved and explained', async (t) => {
  const page = await open(t, { init: () => {
    const Real = window.MediaRecorder;
    window.MediaRecorder = class extends Real { constructor(...args) { super(...args); window.recorder = this; } };
  } });
  await mode(page, 'VIDEO').click();
  await btn(page, 'Start recording').click();
  await btn(page, 'Stop recording').waitFor();
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.recorder.stop());
  await page.locator('body[data-photos="1"]:not([data-recording])').waitFor();
  await page.getByText(/stopped unexpectedly/i).waitFor();
  await btn(page, 'Start recording').waitFor();
});

test('a video still being saved appears in an already open gallery', async (t) => {
  const page = await open(t, { init: () => {
    // Hold the save until the gallery is open.
    const add = IDBObjectStore.prototype.add;
    const stop = MediaRecorder.prototype.stop;
    MediaRecorder.prototype.stop = function () { setTimeout(() => stop.call(this), 1000); };
    IDBObjectStore.prototype.add = function (...args) { window.savedInGallery = !!document.querySelector('#gallery'); return add.apply(this, args); };
  } });
  await mode(page, 'VIDEO').click();
  await btn(page, 'Start recording').click();
  await btn(page, 'Stop recording').waitFor();
  await page.waitForTimeout(1200);
  await btn(page, 'Stop recording').click();
  await btn(page, 'Open gallery').click();
  await page.locator('#grid button').waitFor();
  assert.equal(await page.evaluate(() => window.savedInGallery), true);
});
