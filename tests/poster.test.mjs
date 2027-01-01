import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { manage, newParty, openOrganizer, scan, btn } from './helpers.mjs';

const design = async (party) => (await manage('GET', `/${party.code}/poster`)).design;
const saved = (page) => page.waitForFunction(() => document.querySelector('#saving')?.textContent === 'Saved');
const thing = (page, name) => page.locator(`#canvas g[aria-label^="${name}"]`);
const scanned = (page, result) => page.locator(`#scan[data-scan="${result}"]`).waitFor();
/** Waits for a change to be made and then stored. */
async function stored(page, party, check) {
  for (let i = 0; i < 40; i++) { const now = await design(party); if (now && check(now)) return now; await page.waitForTimeout(100); }
  assert.fail(`not stored: ${JSON.stringify(await design(party))}`);
}
async function edit(t, change, options) {
  const party = await newParty({ name: 'Poster', ...change });
  const page = await openOrganizer(t, { path: `organizer/#${party.code}/poster`, ...options });
  await page.locator('#canvas[data-ready="true"]').waitFor();
  return { party, page, link: `${new URL(page.url()).origin}/camera/${party.code}` };
}
// A 60×30 red PNG, made in the page.
const redImage = (page) => page.evaluate(async () => {
  const c = new OffscreenCanvas(60, 30), g = c.getContext('2d');
  g.fillStyle = 'red'; g.fillRect(0, 0, 60, 30);
  return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())];
}).then((bytes) => ({ name: 'red.png', mimeType: 'image/png', buffer: Buffer.from(bytes) }));

test('changes show at once, save by themselves and can be undone', async (t) => {
  const { party, page } = await edit(t);
  assert.equal(await design(party), null); // looking isn't changing
  await thing(page, 'Scan. Snap.').click();
  await page.getByLabel('Text', { exact: true }).fill('Selfie time');
  await thing(page, 'Selfie time').waitFor();
  await page.getByLabel('Font').selectOption('lobster');
  await stored(page, party, (d) => d.items.some((i) => i.text === 'Selfie time' && i.font === 'lobster'));
  await saved(page);
  await page.reload();
  await thing(page, 'Selfie time').click();
  await page.getByLabel('Color #e8442e').click();
  await btn(page, 'Undo').click();
  await stored(page, party, (d) => d.items.find((i) => i.text === 'Selfie time').color === '#000000');
  await btn(page, 'Redo').click();
  await stored(page, party, (d) => d.items.find((i) => i.text === 'Selfie time').color === '#e8442e');
});

test('things can be dragged, snap to the middle, and be resized', async (t) => {
  const { party, page } = await edit(t);
  const headline = thing(page, 'Scan. Snap.'), middle = async (l) => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const drag = async ([x, y], dx, dy) => { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: 4 }); await page.mouse.up(); };
  await drag(await middle(headline), 60, 0);
  let item = (await stored(page, party, (d) => d.items.find((i) => i.id === 'headline').x > 55)).items.find((i) => i.id === 'headline');
  assert.equal(item.y, 72.5);
  await drag(await middle(headline), -58, 0);
  await stored(page, party, (d) => d.items.find((i) => i.id === 'headline').x === 50); // 2 px off, but snapped
  const { size } = item;
  await drag(await middle(page.locator('#canvas [data-handle]')), 40, 10);
  item = (await stored(page, party, (d) => d.items.find((i) => i.id === 'headline').size > size)).items.find((i) => i.id === 'headline');
  assert.equal(item.x, 50);
  await btn(page, 'Undo').click(); // the whole drag is one step
  await stored(page, party, (d) => d.items.find((i) => i.id === 'headline').size === size);
});

test('everything works from the keyboard; the QR code can’t be deleted or made too small', async (t) => {
  const { party, page } = await edit(t);
  await thing(page, 'QR code').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowLeft');
  for (let i = 0; i < 30; i++) await page.keyboard.press('-');
  await page.keyboard.press('Delete');
  const qr = (await stored(page, party, (d) => d.items.find((i) => i.kind === 'qr').w === 24)).items.find((i) => i.kind === 'qr');
  assert.deepEqual([qr.x, qr.y], [45, 45]);
  assert.equal(await btn(page, 'Delete').count(), 0);
  await thing(page, 'Scan. Snap.').focus();
  await page.keyboard.press('Delete');
  await stored(page, party, (d) => !d.items.some((i) => i.id === 'headline'));
});

test('it warns when the QR code is covered or too light', async (t) => {
  const { page } = await edit(t);
  await scanned(page, 'good');
  await btn(page, 'Box').click(); // lands on the middle of the page
  await page.getByLabel('Width').fill('60');
  await page.getByLabel('Height').fill('40');
  await scanned(page, 'bad');
  await page.getByText('This QR code doesn’t scan').waitFor();
  await btn(page, 'Delete').click();
  await scanned(page, 'good');
  await thing(page, 'QR code').click();
  await page.getByLabel('Corners color #ffd60a').click();
  await page.locator('#scan[data-scan="contrast"], #scan[data-scan="bad"]').waitFor();
});

test('images work as background, picture and logo, and show in the downloaded poster', async (t) => {
  const { party, page, link } = await edit(t);
  const choose = async (name) => { const chooser = page.waitForEvent('filechooser'); await btn(page, name).click(); await (await chooser).setFiles(await redImage(page)); };
  await choose('Use a photo');
  await page.getByLabel('Darker photo').fill('0');
  await stored(page, party, (d) => d.background.image && d.background.dim === 0);
  await page.getByRole('complementary').getByRole('button', { name: 'Image' }).click({ trial: true });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('complementary').getByRole('button', { name: 'Image' }).click();
  await (await chooser).setFiles(await redImage(page));
  const picture = (await stored(page, party, (d) => d.items.some((i) => i.kind === 'image'))).items.find((i) => i.kind === 'image');
  assert.equal(picture.ratio, 0.5);
  await page.locator('#canvas').focus().catch(() => {});
  await btn(page, 'Delete').click();
  await thing(page, 'QR code').click();
  await choose('Put your logo in the middle');
  await stored(page, party, (d) => d.items.find((i) => i.kind === 'qr').middle === 'image');
  await scanned(page, 'good');
  const download = page.waitForEvent('download');
  await page.getByRole('banner').getByRole('button', { name: 'Image' }).click();
  const png = readFileSync(await (await download).path());
  assert.equal(await scan(png, page), link);
  const corner = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))])), g = new OffscreenCanvas(1, 1).getContext('2d');
    g.drawImage(bitmap, 30, 30, 1, 1, 0, 0, 1, 1);
    return [bitmap.width, bitmap.height, ...g.getImageData(0, 0, 1, 1).data];
  }, png.toString('base64'));
  assert.deepEqual(corner, [2480, 3507, 255, 0, 0, 255]);
});

test('the downloaded poster has its fonts, like the one on screen', async (t) => {
  const { page } = await edit(t, { name: 'Əhməd və Şəbnəm' });
  await btn(page, 'Bold').click();
  await page.locator('#canvas[data-ready="true"]').waitFor();
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 420, height: 594 });
  await page.locator('#poster svg[data-ready="true"]').waitFor();
  const printed = await page.screenshot();
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 1280, height: 800 });
  const download = page.waitForEvent('download');
  await page.getByRole('banner').getByRole('button', { name: 'Image' }).click();
  const png = readFileSync(await (await download).path());
  const difference = await page.evaluate(async (images) => {
    const [a, b] = await Promise.all(images.map(async (base64) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))])), g = new OffscreenCanvas(210, 297).getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(bitmap, 0, 0, 210, 297);
      return g.getImageData(0, 0, 210, 297).data;
    }));
    return a.filter((v, i) => Math.abs(v - b[i]) > 90).length / a.length;
  }, [printed.toString('base64'), png.toString('base64')]);
  assert.ok(difference < 0.01, String(difference));
});

test('a design can be copied from another party, and the details page prints it', async (t) => {
  const { party, page } = await edit(t, { name: 'First' });
  await btn(page, 'Midnight').click();
  await stored(page, party, (d) => d.background.color === '#101022');
  const second = await newParty({ name: 'Second' });
  await page.goto(page.url().replace(party.code, second.code));
  await page.reload();
  await page.getByLabel('Use the design of another party').selectOption(party.code);
  await page.getByText('Design copied').waitFor();
  await thing(page, 'Second').waitFor(); // its own name on it
  await page.getByRole('link', { name: 'Back to the party' }).click();
  await page.getByRole('link', { name: 'Design poster' }).waitFor();
  assert.equal(await page.locator('#poster svg > rect').first().getAttribute('fill'), '#101022');
});

test('every template scans on every page size', async (t) => {
  const { page, link } = await edit(t, { name: 'Anna & Murad’s 30th birthday weekend', date: '2027-07-10' });
  for (const name of ['Sunny', 'Paper', 'Midnight', 'Elegant', 'Confetti', 'Bold']) {
    await btn(page, name).click();
    await page.locator('#canvas[data-ready="true"]').waitFor();
    // With the real fonts: texts, code and QR code stay clear of each other.
    const touching = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll('#canvas g[role=button]')].filter((g) => !/^(Circle|Box)/.test(g.ariaLabel)).map((g) => [g.ariaLabel.slice(0, 20), g.getBoundingClientRect()]);
      return boxes.flatMap(([a, p], i) => boxes.slice(i + 1).filter(([, q]) => p.bottom > q.top + 1.5 && q.bottom > p.top + 1.5).map(([b]) => `${a} / ${b}`));
    });
    assert.deepEqual(touching, [], name);
    for (const [size, w, h] of [['a4', 595, 842], ['square', 600, 600]]) {
      await page.getByLabel('Size', { exact: true }).selectOption(size);
      await page.emulateMedia({ media: 'print' });
      await page.setViewportSize({ width: w, height: h });
      assert.equal(await scan(await page.screenshot(), page), link, `${name} ${size}`);
      await page.emulateMedia({ media: 'screen' });
      await page.setViewportSize({ width: 1280, height: 800 });
    }
  }
});

for (const [w, h] of [[320, 568], [844, 390], [1280, 800]]) {
  test(`the designer fits at ${w}x${h}`, async (t) => {
    const { page } = await edit(t, { name: 'A very long party name that has to wrap somewhere, really' }, { viewport: { width: w, height: h } });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1));
    const poster = await page.locator('#canvas').boundingBox();
    assert.ok(poster.width > 90 && poster.x >= 0 && poster.y >= 0 && poster.x + poster.width <= w && poster.y + poster.height <= h, JSON.stringify(poster));
    assert.ok(await page.getByRole('complementary').evaluate((e) => e.clientHeight > 90 && e.scrollWidth <= e.clientWidth), 'settings');
  });
}
