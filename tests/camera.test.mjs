import test from 'node:test';
import assert from 'node:assert/strict';
import { open, btn, shoot, newest } from './helpers.mjs';

test('switching cameras releases the first one and tags front photos', async (t) => {
  const page = await open(t);
  await btn(page, 'Switch to front camera').click();
  await btn(page, 'Switch to back camera').waitFor();
  const s = await page.evaluate(() => window.streams.map((x) => ({ state: x.track.readyState, id: x.track.getSettings().deviceId })));
  assert.equal(s[0].state, 'ended');
  assert.equal(s.at(-1).state, 'live');
  assert.notEqual(s[0].id, s.at(-1).id);
  await shoot(page);
  assert.equal((await newest(page)).facing, 'user');
});

test('back flash turns the light on for the photo and off afterwards', async (t) => {
  const page = await open(t, { init: () => {
    window.torch = [];
    const caps = MediaStreamTrack.prototype.getCapabilities;
    MediaStreamTrack.prototype.getCapabilities = function () { return { ...caps.call(this), torch: true }; };
    MediaStreamTrack.prototype.applyConstraints = async function (c) { window.torch.push(c.advanced[0].torch); };
  } });
  await btn(page, 'Flash off').click();
  await btn(page, 'Flash on').waitFor();
  await shoot(page);
  await page.waitForFunction(() => window.torch.length >= 2);
  assert.deepEqual(await page.evaluate(() => window.torch), [true, false]);
});

test('an unsupported back flash explains itself', async (t) => {
  const page = await open(t);
  await btn(page, 'Flash off').click();
  await page.getByRole('status').filter({ hasText: /flash/i }).waitFor();
  assert.equal(await btn(page, 'Flash on').count(), 0);
});

test('front flash lights the screen white', async (t) => {
  const page = await open(t);
  await btn(page, 'Switch to front camera').click();
  await btn(page, 'Switch to back camera').waitFor();
  await btn(page, 'Flash off').click();
  const lit = page.locator('#screen-flash').waitFor({ state: 'visible' });
  await btn(page, 'Take photo').click();
  await lit;
  await page.locator('body[data-photos="1"]').waitFor();
  await page.locator('#screen-flash').waitFor({ state: 'hidden' });
});
