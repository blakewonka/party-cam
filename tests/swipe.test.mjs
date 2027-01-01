import test from 'node:test';
import assert from 'node:assert/strict';
import { open, openHost, btn, mode, newParty, shoot } from './helpers.mjs';

// A finger that drags sideways by `dx` pixels; `hold` keeps it there and returns how to lift it.
async function swipe(page, dx, { from = 200, y = 400, hold = false } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === null ? [] : [{ x, y }] });
  await send('touchStart', from);
  for (let i = 1; i <= 12; i++) { await send('touchMove', from + dx * i / 12); await page.waitForTimeout(16); }
  const lift = () => send('touchEnd', null);
  if (hold) return lift;
  await lift();
}
/** Which photo is shown, and that it's exactly in place. */
const shows = (page, n) => page.waitForFunction((n) => {
  const strip = document.querySelector('#strip'), slide = strip?.querySelector('[data-slide]:not([inert])');
  return !!slide && strip.children[n] === slide && Math.abs(slide.getBoundingClientRect().left) < 1;
}, n);

test('swiping moves through the photos, and the buttons belong to the one that’s shown', async (t) => {
  const page = await open(t, { at: await newParty({ name: 'Swipe' }) });
  await shoot(page, 4);
  await btn(page, 'Open gallery').click();
  const ids = await page.locator('#grid [data-id]').evaluateAll((all) => all.map((e) => e.dataset.id));
  await page.locator('#grid button').first().click();
  await shows(page, 0);
  await swipe(page, 250, { from: 60 }); // nothing newer
  await shows(page, 0);
  await swipe(page, -260, { from: 320 });
  await shows(page, 1);
  // It follows the finger while it's down. Let go without a flick, a little isn't enough.
  const lift = await swipe(page, -110, { from: 300, hold: true });
  await page.waitForTimeout(150);
  const left = await page.evaluate(() => document.querySelector('#strip').children[1].getBoundingClientRect().left);
  assert.ok(left < -80 && left > -112, `${left}`);
  await lift();
  await shows(page, 1);
  await swipe(page, -60, { from: 320 }); // a flick is
  await shows(page, 2);
  await btn(page, 'Newer').click();
  await shows(page, 1);
  // Only what's near is loaded.
  assert.ok(await page.locator('#strip img').count() <= 3);
  const deleted = await page.locator('#strip [data-slide]:not([inert])').getAttribute('data-slide');
  await btn(page, 'Delete photo').click();
  await btn(page, 'Delete').click();
  await page.locator('body[data-photos="3"]').waitFor();
  assert.deepEqual(await page.locator('#grid [data-id]').evaluateAll((all) => all.map((e) => e.dataset.id)), ids.filter((id) => id !== deleted));
});

test('turning the phone and new photos keep the same photo in view; arrow keys move one at a time', async (t) => {
  const party = await newParty({ name: 'Turn' }), guest = await open(t, { at: party, name: 'Ana' });
  await shoot(guest, 3);
  const host = await openHost(t, { at: party, viewport: { width: 393, height: 852 }, hasTouch: true });
  await host.locator('#grid li').nth(2).waitFor();
  await host.locator('#grid li button').nth(0).click();
  await shows(host, 0);
  await host.keyboard.press('ArrowRight');
  await shows(host, 1);
  const id = await host.locator('#strip [data-slide]:not([inert])').getAttribute('data-slide');
  await host.setViewportSize({ width: 852, height: 393 });
  await shows(host, 1);
  await shoot(guest); // comes in before it
  await host.locator('#strip [data-slide]').nth(3).waitFor({ state: 'attached' });
  await shows(host, 2);
  assert.equal(await host.locator('#strip [data-slide]:not([inert])').getAttribute('data-slide'), id);
  await host.keyboard.press('ArrowRight');
  await shows(host, 3);
  await host.keyboard.press('ArrowRight'); // the last one
  await shows(host, 3);
});

test('a video plays when it’s swiped to and pauses when it’s left; its position bar doesn’t swipe', async (t) => {
  const page = await open(t, { at: await newParty({ name: 'Mixed' }) });
  await shoot(page);
  await mode(page, 'VIDEO').click();
  await btn(page, 'Start recording').click();
  await btn(page, 'Stop recording').waitFor();
  await page.waitForTimeout(3000);
  await btn(page, 'Stop recording').click();
  await page.locator('body[data-photos="2"]').waitFor();
  await btn(page, 'Open gallery').click();
  await page.locator('#grid button').nth(1).click();
  await shows(page, 1);
  const video = page.locator('#strip video');
  assert.ok(await video.evaluate((v) => v.paused && v.currentTime === 0));
  await swipe(page, 260, { from: 60 });
  await shows(page, 0);
  await page.waitForFunction(() => !document.querySelector('#strip video').paused);
  const bar = await page.locator('[data-scrubber]').boundingBox();
  await swipe(page, -bar.width * 0.6, { from: bar.x + bar.width * 0.8, y: bar.y + bar.height / 2 });
  await shows(page, 0);
  await page.keyboard.press('Tab'); // still inside the viewer
  await swipe(page, -260, { from: 320 });
  await shows(page, 1);
  assert.ok(await video.evaluate((v) => v.paused));
  await page.keyboard.press('ArrowLeft'); // the keyboard hasn't lost its place
  await shows(page, 0);
});
