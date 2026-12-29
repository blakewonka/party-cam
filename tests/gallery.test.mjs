import test from 'node:test';
import assert from 'node:assert/strict';
import { open, btn, shoot } from './helpers.mjs';

test('the gallery shows three square columns, newest first, and filters by camera', async (t) => {
  const page = await open(t);
  await shoot(page, 3);
  await btn(page, 'Switch to front camera').click();
  await btn(page, 'Switch to back camera').waitFor();
  await shoot(page);
  await btn(page, 'Open gallery').click();
  const tiles = page.locator('#grid button');
  assert.equal(await tiles.count(), 4);
  assert.match(await tiles.first().getAttribute('aria-label'), /front/i);
  const [a, , c, d] = await tiles.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
  assert.equal(a.top, c.top);
  assert.ok(d.top > a.top);
  assert.ok(Math.abs(a.width - a.height) < 1);
  await page.getByRole('combobox').selectOption('user');
  assert.equal(await tiles.count(), 1);
  await btn(page, 'Back to camera').click();
  await btn(page, 'Take photo').waitFor();
});

test('selected photos can be deleted after confirming', async (t) => {
  const page = await open(t);
  await shoot(page, 3);
  await btn(page, 'Open gallery').click();
  await btn(page, 'Select photos').click();
  await page.locator('#grid button').nth(0).click();
  await page.locator('#grid button').nth(1).click();
  await page.getByText('2 selected').waitFor();
  await btn(page, 'Delete selected').click();
  await btn(page, 'Cancel').click();
  assert.equal(await page.locator('#grid button').count(), 3);
  await btn(page, 'Delete selected').click();
  await btn(page, 'Delete').click();
  await page.locator('body[data-photos="1"]').waitFor();
  assert.equal(await page.locator('#grid button').count(), 1);
});

test('a photo opens full screen and can be deleted', async (t) => {
  const page = await open(t);
  await shoot(page);
  await btn(page, 'Open gallery').click();
  await page.locator('#grid button').click();
  await page.waitForFunction(() => document.querySelector('#viewer img')?.naturalWidth > 0);
  await btn(page, 'Delete photo').click();
  await btn(page, 'Delete').click();
  await page.getByText('No photos yet').waitFor();
});

test('settings show storage used and delete everything', async (t) => {
  const page = await open(t);
  await shoot(page, 2);
  await btn(page, 'Open gallery').click();
  await btn(page, 'Settings').click();
  await page.getByText(/2 photos, [\d.]+ [KM]B/).waitFor();
  await btn(page, 'Delete all photos').click();
  await btn(page, 'Delete').click();
  await page.locator('body[data-photos="0"]').waitFor();
});
