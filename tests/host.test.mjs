import test from 'node:test';
import assert from 'node:assert/strict';
import { open, openHost, btn, mode, party, shoot } from './helpers.mjs';

const tiles = (page) => page.locator('#grid li');

test('a guest’s photo appears on the open dashboard with their name, and can be viewed', async (t) => {
  const host = await openHost(t);
  await host.getByText('No photos yet').waitFor();
  const guest = await open(t, { name: 'Ana' });
  await shoot(guest);
  const photo = host.getByRole('button', { name: /^Photo by Ana/ });
  await photo.waitFor(); // without reloading
  await photo.click();
  await host.waitForFunction(() => document.querySelector('#viewer img')?.naturalWidth > 300);
  const download = host.waitForEvent('download');
  await host.getByRole('link', { name: 'Download photo' }).click();
  assert.match((await download).suggestedFilename(), /^party-cam-.*\.jpg$/);
  await btn(host, 'Close photo').click();
  const all = host.waitForEvent('download');
  await host.getByRole('link', { name: 'Download all' }).click();
  assert.equal((await all).suggestedFilename(), `party-cam-${party.code}.zip`);
  await btn(guest, 'Open gallery').click();
  await guest.getByText('All shared with the host').waitFor();
});

test('a guest’s deleted photo leaves the dashboard; the host’s delete leaves the guest’s copy', async (t) => {
  const host = await openHost(t);
  const guest = await open(t, { name: 'Ben' });
  await shoot(guest, 2);
  const byBen = host.getByRole('button', { name: /^Photo by Ben/ });
  await byBen.nth(1).waitFor();
  await btn(guest, 'Open gallery').click();
  await guest.locator('#grid button').first().click();
  await btn(guest, 'Delete photo').click();
  await btn(guest, 'Delete').click();
  await host.waitForFunction(() => document.querySelectorAll('[aria-label^="Photo by Ben"]').length === 1);
  await byBen.click();
  await btn(host, 'Delete photo').click();
  await btn(host, 'Delete').click();
  await byBen.waitFor({ state: 'detached' });
  await guest.reload();
  await guest.locator('body[data-photos="1"]').waitFor();
});

test('photos taken offline are shared once the connection is back', async (t) => {
  const host = await openHost(t);
  const guest = await open(t, { name: 'Caro' });
  await guest.context().setOffline(true);
  await shoot(guest);
  await btn(guest, 'Open gallery').click();
  await guest.getByText('1 waiting to be shared').waitFor();
  await guest.context().setOffline(false);
  await guest.getByText('All shared with the host').waitFor();
  await host.getByRole('button', { name: /^Photo by Caro/ }).waitFor();
});

test('a guest’s video plays on the dashboard', async (t) => {
  const host = await openHost(t);
  const guest = await open(t, { name: 'Dan' });
  await mode(guest, 'VIDEO').click();
  await btn(guest, 'Start recording').click();
  await btn(guest, 'Stop recording').waitFor();
  await guest.waitForTimeout(1500);
  await btn(guest, 'Stop recording').click();
  await host.getByRole('button', { name: /^Video by Dan/ }).click();
  await host.waitForFunction(() => document.querySelector('#viewer video')?.videoWidth > 0);
});

test('photos from before sharing existed stay private', async (t) => {
  const guest = await open(t, { start: false });
  await btn(guest, 'Start camera').waitFor();
  await guest.waitForFunction(async () => (await indexedDB.databases()).some((d) => d.version === 2));
  // What the previous version left behind: database version 1 and no upload state.
  await guest.evaluate(async () => {
    const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => no(r.error); });
    const db = await done(indexedDB.open('party-cam'));
    const blob = new Blob([new Uint8Array([255, 216, 255, 0])], { type: 'image/jpeg' });
    await done(db.transaction('photos', 'readwrite').objectStore('photos').add({ id: 'a'.repeat(32), createdAt: 1, facing: 'user', width: 1, height: 1, blob, thumb: blob }));
    db.close();
  });
  const sent = [];
  guest.on('request', (r) => { if (r.url().includes('/api/')) sent.push(r.url()); });
  await guest.reload();
  await guest.locator('body[data-photos="1"]').waitFor();
  await btn(guest, 'Start camera').click();
  await guest.locator('body[data-camera="live"]').waitFor();
  await shoot(guest);
  await btn(guest, 'Open gallery').click();
  await guest.getByText('1 only on this phone').waitFor();
  assert.ok(!sent.some((u) => u.includes('a'.repeat(32))), sent.join());
});

test('the dashboard needs the password', async (t) => {
  const page = await openHost(t, { password: 'wrong' });
  await page.getByText('That password isn’t right.').waitFor();
  assert.equal(await tiles(page).count(), 0);
  await page.getByLabel('Password').fill(party.password);
  await btn(page, 'Log in').click();
  await btn(page, 'Log out').click();
  await page.getByLabel('Password').waitFor();
  await page.reload();
  await page.getByLabel('Password').waitFor();
});

for (const [w, h] of [[320, 568], [844, 390], [1280, 800]]) {
  test(`the dashboard fits at ${w}x${h}`, async (t) => {
    const page = await openHost(t, { viewport: { width: w, height: h } });
    await btn(page, 'Log out').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
}

test('the pages load nothing from other servers', async (t) => {
  const guest = await open(t), host = await openHost(t);
  for (const page of [guest, host]) {
    const problems = [];
    page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) problems.push(m.text()); });
    await page.reload({ waitUntil: 'networkidle' });
    assert.deepEqual(problems, []);
  }
});
