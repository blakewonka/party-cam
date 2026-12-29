import test from 'node:test';
import assert from 'node:assert/strict';
import { open, btn, shoot, newest } from './helpers.mjs';

test('asks for the back camera without a microphone and shows a live preview', async (t) => {
  const page = await open(t);
  const c = await page.evaluate(() => window.streams[0].constraints);
  assert.equal(c.video.facingMode.ideal, 'environment');
  assert.equal(c.audio, false);
  const shot = await page.locator('#preview').screenshot();
  assert.ok(shot.length > 5000, 'preview looks blank');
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

test('warmth changes the saved photo', async (t) => {
  const page = await open(t);
  await shoot(page);
  const plain = await newest(page);
  await btn(page, 'Color temperature').click();
  await page.getByRole('slider', { name: 'Color temperature' }).fill('1');
  await shoot(page);
  const warm = await newest(page);
  assert.ok(warm.r / warm.b > (plain.r / plain.b) * 1.1, JSON.stringify({ plain, warm }));
});

test('brightness changes the saved photo and its value resets on tap', async (t) => {
  const page = await open(t);
  await shoot(page);
  const plain = await newest(page);
  await page.getByRole('button', { name: /^Brightness/ }).click();
  const slider = page.getByRole('slider', { name: 'Brightness' });
  await slider.fill('-1.5');
  await shoot(page);
  const dark = await newest(page);
  assert.ok(dark.g < plain.g * 0.8, JSON.stringify({ plain, dark }));
  await page.getByRole('button', { name: 'Reset to 0' }).click();
  assert.equal(await slider.inputValue(), '0');
});

test('the chevron hides and shows the adjustment buttons', async (t) => {
  const page = await open(t);
  await btn(page, 'Hide adjustments').click();
  await btn(page, 'Color temperature').waitFor({ state: 'hidden' });
  await btn(page, 'Show adjustments').click();
  await btn(page, 'Color temperature').waitFor();
});

test('choosing 50 mm crops the photo', async (t) => {
  const page = await open(t);
  await shoot(page);
  const wide = await newest(page);
  await btn(page, '50 mm').click();
  await page.locator('button[aria-pressed="true"]', { hasText: '50' }).waitFor();
  await shoot(page);
  const tight = await newest(page);
  assert.ok(tight.width < wide.width * 0.6);
  assert.equal(await btn(page, '13 mm').count(), 0);
});
