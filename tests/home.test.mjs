import test from 'node:test';
import assert from 'node:assert/strict';
import { btn, newParty, open, openHost, shoot } from './helpers.mjs';

const openHome = (t, options) => openHost(t, { path: '', ...options });
const card = (page, party) => page.locator(`#parties [data-id="${party.code}"]`);

test('the home screen links to every page of a party', async (t) => {
  const party = await newParty({ name: 'Links' }), page = await openHome(t, { permissions: ['clipboard-read', 'clipboard-write'] });
  for (const [link, proof] of [['Camera', () => page.getByRole('button', { name: 'Start camera' })], ['Photos', () => page.getByText('No photos yet')], ['Poster', () => page.locator('#canvas')], ['Manage', () => page.getByRole('heading', { name: 'Invite guests' })]]) {
    await card(page, party).getByRole('link', { name: link }).click();
    await proof().waitFor();
    await page.goto(new URL('/', page.url()).href);
  }
  await btn(card(page, party), 'Copy guest link').click();
  await page.getByText('Guest link copied').waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), new RegExp(`/camera/${party.code}$`));
  await page.getByRole('link', { name: 'Manage parties' }).click();
  await page.getByRole('link', { name: 'Home' }).click();
  await page.getByRole('heading', { name: 'Party Cam' }).waitFor();
});

test('a new photo shows up on the home screen by itself', async (t) => {
  const party = await newParty({ name: 'Live' }), page = await openHome(t), guest = await open(t, { at: party, name: 'Ana' });
  await card(page, party).getByText('No photos yet').waitFor();
  await shoot(guest);
  const photo = page.getByRole('link', { name: /^Photo by Ana at Live/ });
  await photo.waitFor();
  await page.waitForFunction(() => document.querySelector('#latest img')?.naturalWidth > 0);
  assert.match(await card(page, party).innerText(), /Photos\s+1/);
  await photo.click();
  await page.getByRole('button', { name: /^Photo by Ana/ }).waitFor();
});

for (const [w, h] of [[320, 568], [393, 852], [844, 390], [1280, 800]]) {
  test(`the home screen fits at ${w}x${h}`, async (t) => {
    const party = await newParty({ name: 'A very long party name that has to wrap somewhere, really' });
    const page = await openHome(t, { viewport: { width: w, height: h } });
    await card(page, party).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
}
