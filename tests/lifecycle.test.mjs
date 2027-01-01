import test from 'node:test';
import assert from 'node:assert/strict';
import { open, btn, party, shoot } from './helpers.mjs';

test('the timer delays the photo and a second tap cancels it', async (t) => {
  const page = await open(t);
  await btn(page, 'Timer off').click();
  await btn(page, 'Timer 3 seconds').waitFor();
  await btn(page, 'Take photo').click();
  await btn(page, 'Cancel timer').click();
  await page.waitForTimeout(3300);
  assert.equal(await page.locator('body').getAttribute('data-photos'), '0');
  await shoot(page);
});

test('leaving the page releases the camera and returning restarts it', async (t) => {
  const page = await open(t);
  const hide = (hidden) => page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await hide(true);
  await page.waitForFunction(() => window.streams.at(-1).track.readyState === 'ended');
  await hide(false);
  await page.waitForFunction(() => window.streams.at(-1).track.readyState === 'live');
  await page.locator('body[data-camera="live"]').waitFor();
});

for (const [name, text] of [['NotAllowedError', /permission|allow/i], ['NotFoundError', /no camera/i], ['NotReadableError', /another app/i]]) {
  test(`${name} shows a helpful message with a retry`, async (t) => {
    const page = await open(t, { start: false, init: `navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('x', '${name}'); }` });
    const start = btn(page, 'Start camera');
    if (await start.isVisible()) await start.click();
    await page.getByText(text).first().waitFor();
    await btn(page, 'Try again').waitFor();
  });
}

test('full storage keeps the photo available to download', async (t) => {
  const page = await open(t, { init: () => {
    IDBObjectStore.prototype.add = () => { throw new DOMException('full', 'QuotaExceededError'); };
  } });
  await btn(page, 'Take photo').click();
  await page.getByText(/storage is full/i).waitFor();
  const download = page.waitForEvent('download');
  await btn(page, 'Download').click();
  assert.match((await download).suggestedFilename(), /^party-cam-.*\.jpg$/);
  assert.equal(await page.locator('body').getAttribute('data-photos'), '0');
});

test('without a party code the camera asks for one', async (t) => {
  const page = await open(t, { start: false });
  const { origin } = new URL(page.url());
  for (const path of ['/', '/camera']) {
    await page.goto(origin + path);
    await page.getByLabel('Party code').waitFor();
  }
  await page.getByLabel('Party code').fill('aaaaaaaa');
  await btn(page, 'Continue').click();
  await page.getByText('There’s no party with this code').waitFor();
  await page.getByLabel('Party code').fill(` ${party.code.toUpperCase()} `);
  await btn(page, 'Continue').click();
  await page.getByRole('heading', { name: party.name }).waitFor();
});
