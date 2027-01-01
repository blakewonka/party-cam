import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { open, openHost, openOrganizer, btn, manage, mode, newParty, shoot } from './helpers.mjs';

const dialog = (page) => page.getByRole('dialog');

test('the organizer creates a party, and its link, QR code and host password work', async (t) => {
  const page = await openOrganizer(t, { permissions: ['clipboard-read', 'clipboard-write'] });
  await btn(page, 'New party').click();
  await page.getByLabel('Name').fill('Anna’s birthday');
  await page.getByLabel('Welcome message').fill('So glad you came!');
  await btn(page, 'Create party').click();
  await page.getByRole('heading', { name: 'Anna’s birthday is ready' }).waitFor();
  await btn(page, 'Copy guest link').click();
  await page.getByText('Guest link copied').waitFor(); // above the dialog
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const code = link.split('/').at(-1);
  await btn(page, 'Copy host password').click();
  const password = await page.evaluate(() => navigator.clipboard.readText());
  await btn(page, 'Done').click();
  await page.getByRole('heading', { name: 'Anna’s birthday', level: 1 }).waitFor();

  const guest = await open(t, { at: { code }, start: false });
  await guest.getByText('So glad you came!').waitFor();
  const host = await openHost(t, { at: { code, password } });
  await host.getByText('No photos yet').waitFor();
});

test('the QR code contains the guest link', async (t) => {
  const party = await newParty({ name: 'QR' }), page = await openOrganizer(t);
  await page.locator(`a[href="#${party.code}"]`).click();
  // Draw it the way the page does and compare, since there is no reader here.
  const path = await page.getByRole('img', { name: 'QR code for the camera' }).first().locator('path').nth(1).getAttribute('d');
  const qr = createRequire(import.meta.url)('qrcode-generator')(0, 'M');
  qr.addData(`${new URL(page.url()).origin}/camera/${party.code}`);
  qr.make();
  const size = qr.getModuleCount(), dark = new Set([...path.matchAll(/M(\d+) (\d+)/g)].map(([, x, y]) => `${x - 4},${y - 4}`));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) assert.equal(dark.has(`${x},${y}`), qr.isDark(y, x), `${x},${y}`);
});

test('the list follows what guests do, without reloading', async (t) => {
  const party = await newParty({ name: 'Busy' }), page = await openOrganizer(t);
  const row = page.locator(`a[href="#${party.code}"]`);
  await row.getByText('No photos yet').waitFor();
  const guest = await open(t, { at: party, name: 'Ana' });
  await shoot(guest, 2);
  await page.getByText('Ana shared 2 photos').waitFor();
  assert.match(await row.innerText(), /Photos\s+2[\s\S]*Guests\s+1/);
});

test('closing a party stops its camera and reopening starts it again', async (t) => {
  const party = await newParty({ name: 'Short' }), page = await openOrganizer(t);
  const guest = await open(t, { at: party });
  const recheck = () => guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await shoot(guest);
  await page.locator(`a[href="#${party.code}"]`).click();
  await btn(page, 'Close party').click();
  await btn(dialog(page), 'Close party').click();
  await btn(page, 'Reopen party').waitFor();
  await recheck();
  await guest.getByText('The party is over').waitFor();
  assert.equal(await guest.evaluate(() => window.streams.at(-1).track.readyState), 'ended');
  await btn(guest, 'See your photos').click();
  assert.equal(await guest.locator('#grid button').count(), 1);
  await btn(guest, 'Back').click();
  await btn(page, 'Reopen party').click();
  await btn(page, 'Close party').waitFor();
  await recheck();
  await btn(guest, 'Start camera').or(guest.locator('body[data-camera="live"]')).first().waitFor();
});

test('a video being recorded when the party closes is kept and shared', async (t) => {
  const party = await newParty({ name: 'Late video' }), guest = await open(t, { at: party, name: 'Eva' });
  await mode(guest, 'VIDEO').click();
  await btn(guest, 'Start recording').click();
  await btn(guest, 'Stop recording').waitFor();
  await guest.waitForTimeout(1300);
  await manage('POST', `/${party.code}/close`);
  await guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await guest.locator('body[data-photos="1"]').waitFor();
  const host = await openHost(t, { at: party });
  await host.getByRole('button', { name: /^Video by Eva/ }).waitFor();
});

test('a phone keeps each party’s photos apart', async (t) => {
  const [a, b] = [await newParty({ name: 'A' }), await newParty({ name: 'B' })];
  const guest = await open(t, { at: a, name: 'Ana' });
  await shoot(guest);
  await guest.goto(guest.url().replace(a.code, b.code));
  await guest.locator('body[data-photos="0"]').waitFor();
  await btn(guest, 'Start camera').click(); // asked again: someone else is going to see these
  await guest.locator('body[data-camera="live"]').waitFor();
  await shoot(guest);
  for (const party of [a, b]) {
    const host = await openHost(t, { at: party });
    await host.locator('#grid li').first().waitFor();
    assert.equal(await host.locator('#grid li').count(), 1, party.name);
  }
});

test('editing changes what guests see; photos-only parties have no video switch', async (t) => {
  const party = await newParty({ name: 'Before' }), page = await openOrganizer(t);
  await page.locator(`a[href="#${party.code}"]`).click();
  await btn(page, 'Edit').click();
  await page.getByLabel('Name').fill('After');
  await page.getByLabel('Closes by itself at').fill('2099-01-02T03:04');
  await page.getByText('Guests can record videos').click();
  await btn(page, 'Save').click();
  await page.getByRole('heading', { name: 'After', level: 1 }).waitFor();
  await page.getByText(/closes by itself on/).waitFor();
  const guest = await open(t, { at: party, start: false });
  await guest.getByRole('heading', { name: 'After' }).waitFor();
  assert.equal(await mode(guest, 'VIDEO').count(), 0);
  // The time survives opening and saving the form again.
  const before = (await manage('GET', '')).parties.find((p) => p.code === party.code).endsAt;
  await btn(page, 'Edit').click();
  await btn(page, 'Save').click();
  await dialog(page).waitFor({ state: 'detached' });
  assert.equal((await manage('GET', '')).parties.find((p) => p.code === party.code).endsAt, before);
});

test('a new host password is shown once and works', async (t) => {
  const party = await newParty({ name: 'Lost password' }), page = await openOrganizer(t);
  await page.locator(`a[href="#${party.code}"]`).click();
  await btn(page, 'New password').click();
  await btn(dialog(page), 'New password').click();
  const password = await dialog(page).locator('.select-all').innerText();
  await btn(page, 'Done').click();
  const host = await openHost(t, { at: { ...party, password } });
  await host.getByText('No photos yet').waitFor();
});

test('deleting needs the party’s name', async (t) => {
  const party = await newParty({ name: 'Goodbye' }), page = await openOrganizer(t);
  await page.locator(`a[href="#${party.code}"]`).click();
  await btn(page, 'Delete party').click();
  await page.getByLabel(/^Type/).fill('goodbye');
  assert.ok(await btn(dialog(page), 'Delete party').isDisabled());
  await page.getByLabel(/^Type/).fill('Goodbye');
  await btn(dialog(page), 'Delete party').click();
  await page.getByText('Goodbye was deleted').waitFor();
  await page.getByRole('heading', { name: 'Parties' }).waitFor();
  assert.equal(await page.locator(`a[href="#${party.code}"]`).count(), 0);
});

test('the organizer can open a party’s photos without its password', async (t) => {
  const party = await newParty({ name: 'Peek' }), page = await openOrganizer(t);
  await page.locator(`a[href="#${party.code}"]`).click();
  await page.getByRole('link', { name: 'View photos' }).click();
  await page.getByRole('heading', { name: 'Peek' }).waitFor();
  await page.getByText('No photos yet').waitFor();
  await page.getByRole('link', { name: 'Organizer' }).click();
  await page.getByRole('heading', { name: 'Invite guests' }).waitFor();
});

for (const [w, h] of [[320, 568], [844, 390], [1280, 800]]) {
  test(`the organizer pages fit at ${w}x${h}`, async (t) => {
    const party = await newParty({ name: 'A very long party name that has to wrap somewhere, really' });
    const page = await openOrganizer(t, { viewport: { width: w, height: h } });
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    const row = page.locator(`a[href="#${party.code}"]`);
    await row.waitFor();
    assert.ok(await fits(), 'list');
    await row.click();
    await page.getByRole('heading', { name: 'Invite guests' }).waitFor();
    assert.ok(await fits(), 'details');
    await btn(page, 'Edit').click();
    assert.ok(await dialog(page).evaluate((d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().height <= innerHeight), 'form');
  });
}
