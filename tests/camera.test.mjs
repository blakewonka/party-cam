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
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#glow')).opacity === '1');
  const lit = page.locator('#screen-flash').waitFor({ state: 'visible' });
  await btn(page, 'Take photo').click();
  await lit;
  await page.locator('body[data-photos="1"]').waitFor();
  await page.locator('#screen-flash').waitFor({ state: 'hidden' });
});

test('the front camera is mirrored in the preview and the photo, the back one is not', async (t) => {
  const page = await open(t, { init: () => {
    // A stream that is red on its left half and blue on its right.
    const c = Object.assign(document.createElement('canvas'), { width: 600, height: 800 });
    const g = c.getContext('2d');
    setInterval(() => {
      g.fillStyle = 'red'; g.fillRect(0, 0, 300, 800);
      g.fillStyle = 'blue'; g.fillRect(300, 0, 300, 800);
    }, 30);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = c.captureStream(30);
      const facingMode = constraints.video.facingMode.ideal;
      stream.getVideoTracks()[0].getSettings = () => ({ facingMode, deviceId: facingMode });
      return stream;
    };
  } });
  const leftIs = (color) => page.waitForFunction((red) => {
    const c = Object.assign(document.createElement('canvas'), { width: 4, height: 4 }).getContext('2d');
    c.drawImage(document.querySelector('#preview'), 0, 0, 4, 4);
    const [r, , b] = c.getImageData(0, 1, 1, 1).data;
    return red ? r > b + 100 : b > r + 100;
  }, color === 'red');
  await leftIs('red');
  await btn(page, 'Switch to front camera').click();
  await btn(page, 'Switch to back camera').waitFor();
  await leftIs('blue');
  await shoot(page);
  const [r, , b] = await page.evaluate(async () => {
    const db = await new Promise((ok) => { const o = indexedDB.open('party-cam'); o.onsuccess = () => ok(o.result); });
    const [photo] = await new Promise((ok) => { const o = db.transaction('photos').objectStore('photos').getAll(); o.onsuccess = () => ok(o.result); });
    db.close();
    const c = new OffscreenCanvas(4, 4).getContext('2d');
    c.drawImage(await createImageBitmap(photo.blob), 0, 0, 4, 4);
    return [...c.getImageData(0, 1, 1, 1).data];
  });
  assert.ok(b > r + 100, `left side of the photo is not blue: ${r}, ${b}`);
});
