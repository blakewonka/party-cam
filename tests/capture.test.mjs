import test from 'node:test';
import assert from 'node:assert/strict';
import { open, btn, shoot, newest, pinch } from './helpers.mjs';

test('asks for the back camera without a microphone and shows a live preview', async (t) => {
  const page = await open(t);
  const c = await page.evaluate(() => window.streams[0].constraints);
  assert.equal(c.video.facingMode.ideal, 'environment');
  assert.equal(c.audio, false);
  // Live means drawn: some part of the preview becomes brighter than black.
  await page.waitForFunction(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d');
    c.drawImage(document.querySelector('#preview'), 0, 0, 8, 8);
    return c.getImageData(0, 0, 8, 8).data.some((v, i) => i % 4 < 3 && v > 40);
  });
});

test('the shutter saves a 3:4 JPEG that survives a reload', async (t) => {
  const page = await open(t);
  await shoot(page);
  const p = await newest(page);
  assert.equal(p.type, 'image/jpeg');
  assert.ok(Math.abs(p.width / p.height - 0.75) < 0.01, `${p.width}x${p.height}`);
  await page.reload();
  await page.locator('body[data-photos="1"]').waitFor();
});

test('a camera left on manual white balance is set to automatic', async (t) => {
  const page = await open(t, { init: () => {
    window.modes = [];
    const caps = MediaStreamTrack.prototype.getCapabilities;
    MediaStreamTrack.prototype.getCapabilities = function () { return { ...caps.call(this), whiteBalanceMode: ['manual', 'continuous'] }; };
    const settings = MediaStreamTrack.prototype.getSettings;
    MediaStreamTrack.prototype.getSettings = function () { return { ...settings.call(this), whiteBalanceMode: 'manual' }; };
    MediaStreamTrack.prototype.applyConstraints = async function (c) { window.modes.push(c.advanced[0].whiteBalanceMode); };
  } });
  assert.deepEqual(await page.evaluate(() => window.modes), ['continuous']);
});

test('sliding up and down in the frame changes the saved photo', async (t) => {
  const page = await open(t);
  await shoot(page);
  const plain = await newest(page);
  const box = await page.locator('#preview').boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const slide = async (dy) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy, { steps: 20 });
    await page.mouse.up();
  };
  await slide(box.height * 0.4);
  await page.locator('#focus.adjusted').waitFor({ state: 'attached' });
  await shoot(page);
  const dark = await newest(page);
  assert.ok(dark.g < plain.g * 0.8, JSON.stringify({ plain, dark }));
  await slide(-box.height * 0.4);
  await page.locator('#focus:not(.adjusted)').waitFor({ state: 'attached' });
});

test('a tap shows the focus square there and goes back to normal brightness', async (t) => {
  const page = await open(t);
  const box = await page.locator('#preview').boundingBox();
  await page.locator('#preview').click({ position: { x: 120, y: 200 } });
  const square = await page.locator('#focus i').evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  assert.ok(Math.abs(square.x - box.x - 120) < 1.5 && Math.abs(square.y - box.y - 200) < 1.5, JSON.stringify({ square, box }));
  assert.equal(await page.locator('#focus.adjusted').count(), 0);
  await page.locator('#focus').waitFor({ state: 'hidden' });
});

test('pinching out zooms in and crops the photo; pinching in returns to 1×', async (t) => {
  const page = await open(t);
  await shoot(page);
  const wide = await newest(page);
  await pinch(page, 40, 80);
  await page.locator('#zoom', { hasText: '2×' }).waitFor();
  await shoot(page);
  assert.ok(Math.abs((await newest(page)).width / wide.width - 0.5) < 0.02);
  await pinch(page, 80, 10);
  await page.locator('#zoom').waitFor({ state: 'hidden' });
  await shoot(page);
  assert.equal((await newest(page)).width, wide.width);
});

test('one finger does not zoom', async (t) => {
  const page = await open(t);
  await pinch(page, 40, 80, 1);
  assert.equal(await page.locator('#zoom').isVisible(), false);
});

test('a camera that can zoom is zoomed itself instead of cropping', async (t) => {
  const page = await open(t, { init: () => {
    window.zooms = [];
    const caps = MediaStreamTrack.prototype.getCapabilities;
    MediaStreamTrack.prototype.getCapabilities = function () { return { ...caps.call(this), zoom: { min: 0.5, max: 8 } }; };
    MediaStreamTrack.prototype.applyConstraints = async function (c) { window.zooms.push(c.advanced[0].zoom); };
  } });
  await shoot(page);
  const wide = await newest(page);
  await pinch(page, 40, 80);
  await page.waitForFunction(() => Math.abs(window.zooms.at(-1) - 2) < 0.01);
  await shoot(page);
  assert.equal((await newest(page)).width, wide.width);
  await pinch(page, 80, 10);
  await page.waitForFunction(() => window.zooms.at(-1) === 0.5);
  await page.locator('#zoom', { hasText: '0.5×' }).waitFor();
});

test('pinching in past 1× switches to a separate ultra-wide lens, and back', async (t) => {
  const page = await open(t, { init: () => {
    const real = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
    navigator.mediaDevices.enumerateDevices = async () => {
      const cameras = (await real()).filter((d) => d.kind === 'videoinput');
      const main = window.streams[0]?.track.getSettings().deviceId;
      return cameras.map(({ deviceId, kind }) => ({ deviceId, kind, label: deviceId === main ? 'Back Camera' : 'Back Ultra Wide Camera' }));
    };
  } });
  const device = (n) => page.waitForFunction((count) => window.streams.length === count && document.body.dataset.camera === 'live'
    && window.streams.at(-1).track.getSettings().deviceId, n).then((h) => h.jsonValue());
  const main = await device(1);
  await pinch(page, 80, 20);
  assert.notEqual(await device(2), main);
  await page.locator('#zoom', { hasText: '0.5×' }).waitFor();
  await pinch(page, 30, 90);
  assert.equal(await device(3), main);
});
