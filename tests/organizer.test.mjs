import test from 'node:test';
import assert from 'node:assert/strict';
import jsqr from 'jsqr';
import { open, openHost, openOrganizer, btn, manage, mode, newParty, shoot } from './helpers.mjs';

const jsQR = jsqr.default ?? jsqr; // the package predates modules
const dialog = (page) => page.getByRole('dialog');

test('the organizer creates a party, and its links work', async (t) => {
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
  await btn(page, 'Copy party code').click();
  await page.getByText('Party code copied').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), code);
  await btn(page, 'Done').click();
  await page.getByRole('heading', { name: 'Anna’s birthday', level: 1 }).waitFor();

  const guest = await open(t, { at: { code }, start: false });
  await guest.getByText('So glad you came!').waitFor();
  const host = await openHost(t, { at: { code } });
  await host.getByText('No photos yet').waitFor();
});

test('the QR code scans as the guest link, on the page and on the printed poster', async (t) => {
  const party = await newParty({ name: 'QR' }), page = await openOrganizer(t, { deviceScaleFactor: 2 });
  await page.locator(`a[href="#${party.code}"]`).click();
  const link = `${new URL(page.url()).origin}/camera/${party.code}`;
  const scan = async (locator) => {
    const image = (await locator.screenshot()).toString('base64');
    const { data, width, height } = await page.evaluate(async (base64) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      context.drawImage(bitmap, 0, 0);
      return { data: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data], width: bitmap.width, height: bitmap.height };
    }, image);
    return jsQR(Uint8ClampedArray.from(data), width, height)?.data;
  };
  assert.equal(await scan(page.getByRole('img', { name: 'QR code for the camera' })), link);
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 595, height: 842 });
  assert.equal(await scan(page.locator('#poster svg')), link);
  assert.match(await page.locator('#poster').innerText(), /QR[\s\S]*Scan\. Snap\. Share\./);
  assert.ok(await page.locator('#poster').evaluate((el) => el.scrollHeight <= innerHeight && el.scrollWidth <= innerWidth), 'poster fits one page');
});

test('the list follows what guests do, without reloading', async (t) => {
  const party = await newParty({ name: 'Busy' }), page = await openOrganizer(t);
  const row = page.locator(`a[href="#${party.code}"]`);
  await row.getByText('No photos yet').waitFor();
  await row.getByText(`Code ${party.code}`).waitFor();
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

test('the organizer can open a party’s photos and come back', async (t) => {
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
