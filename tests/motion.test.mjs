import test from 'node:test';
import assert from 'node:assert/strict';
import { open, openHost, openOrganizer, btn, newParty, shoot } from './helpers.mjs';

/** Everything that moves (not only fades) from now on, as the page sees it. */
const watch = (page) => page.evaluate(() => {
  window.moved = new Set();
  const look = () => {
    for (const a of document.getAnimations()) {
      const frames = a.effect.getKeyframes(), moves = frames.some((f) => [f.transform, f.translate, f.scale].some((v) => v && !/^(none|matrix\(1, 0, 0, 1, 0, 0\)|translate\(0px(, 0px)?\)|scale\(1\)|translate[XY]\(0(px|%)\)|-50% 0(px|%)|-50%)$/.test(v)));
      if (moves) window.moved.add(`${a.animationName ?? a.transitionProperty ?? 'glide'} ${(a.effect.pseudoElement ?? '')}${a.effect.target?.id || a.effect.target?.className?.baseVal || a.effect.target?.className || a.effect.target?.tagName}`.slice(0, 90));
    }
    requestAnimationFrame(look);
  };
  look();
});
const moved = (page) => page.evaluate(() => [...window.moved]);

test('dialogs close smoothly and then are really gone', async (t) => {
  const page = await openOrganizer(t);
  await btn(page, 'New party').click();
  await page.getByLabel('Name').waitFor();
  await btn(page, 'Cancel').click();
  assert.equal(await page.locator('dialog.modal:has(#party-name)').count(), 1); // on its way out
  await page.locator('dialog.modal:has(#party-name)').waitFor({ state: 'detached' });
  // Opening again while it's leaving works.
  await btn(page, 'New party').click();
  await btn(page, 'Cancel').click();
  await btn(page, 'New party').click();
  await page.getByLabel('Name').fill('Again');
  assert.ok(await page.locator('dialog.modal:has(#party-name)').evaluate((d) => d.open));
});

test('a new photo makes the others glide aside on the dashboard', async (t) => {
  const party = await newParty({ name: 'Glide' }), guest = await open(t, { at: party, name: 'Ana' }), host = await openHost(t, { at: party });
  await shoot(guest);
  await host.locator('#grid[data-live] li').first().waitFor();
  await host.waitForTimeout(400);
  await watch(host);
  await shoot(guest);
  await host.locator('#grid li').nth(1).waitFor();
  await host.waitForFunction(() => [...window.moved].some((m) => m.startsWith('glide')));
  await host.waitForFunction(() => !document.getAnimations().length); // and everything comes to rest
});

test('a photo grows out of the grid and back, leaving nothing behind', async (t) => {
  const page = await open(t);
  await shoot(page, 2);
  await btn(page, 'Open gallery').click();
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => { const start = document.startViewTransition; document.startViewTransition = function (run) { const vt = start.call(document, run); vt.ready.then(() => { window.groups = document.getAnimations().map((a) => a.effect.pseudoElement).filter(Boolean); }, () => {}); return vt; }; });
    await page.locator('#grid button').nth(i).click();
    await page.waitForFunction(() => document.querySelector('#viewer img')?.naturalWidth > 0 && window.groups?.includes('::view-transition-group(photo)'));
    await page.evaluate(() => { window.groups = null; });
    await btn(page, 'Close photo').click();
    await page.waitForFunction(() => !document.querySelector('#viewer') && window.groups?.includes('::view-transition-group(photo)'));
  }
  await page.waitForFunction(() => !document.getAnimations().length);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => getComputedStyle(e).viewTransitionName === 'photo').length), 0);
});

test('with reduced motion nothing moves, and everything still works', async (t) => {
  const party = await newParty({ name: 'Calm' });
  const guest = await open(t, { at: party, name: 'Ana', reducedMotion: 'reduce' });
  await watch(guest);
  await shoot(guest);
  await btn(guest, 'Switch to front camera').click();
  await btn(guest, 'Switch to back camera').waitFor();
  await btn(guest, 'Open gallery').click();
  await guest.locator('#grid button').first().click();
  await btn(guest, 'Close photo').click();
  await btn(guest, 'Select photos').click();
  await guest.locator('#grid button').first().click();
  await btn(guest, 'Delete selected').click();
  await btn(guest.getByRole('dialog'), 'Cancel').click();
  await btn(guest.getByRole('region', { name: 'Gallery' }), 'Cancel').click();
  await guest.waitForTimeout(400);
  assert.deepEqual(await moved(guest), []);

  const page = await openOrganizer(t, { reducedMotion: 'reduce' });
  await watch(page);
  await page.locator(`a[href="#${party.code}"]`).click();
  await btn(page, 'Close party').click();
  await btn(page.getByRole('dialog'), 'Close party').click();
  await btn(page, 'Reopen party').waitFor();
  await page.waitForTimeout(400);
  assert.deepEqual((await moved(page)).filter((m) => !/_|grow-bar/.test(m)), []); // the library's own buttons press by a hair
});
