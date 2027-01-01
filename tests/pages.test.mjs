import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { btn, openPage, mode, shoot } from './helpers.mjs';

// Like GitHub Pages: fixed files under the repository's name, and nothing else.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
async function serve(t) {
  const missing = [], server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname, file = path.startsWith('/party-cam/') ? path.slice('/party-cam/'.length) || 'index.html' : '';
    try { res.writeHead(200, { 'content-type': TYPES[extname(file)] }).end(await readFile(new URL(`../dist-pages/${file}`, import.meta.url))); } catch { missing.push(`${req.method} ${path}`); res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { url: `http://localhost:${server.address().port}/party-cam/`, missing };
}

test('the website without a server takes and keeps photos and videos, and asks nobody for anything', async (t) => {
  const { url, missing } = await serve(t), page = await openPage(t, url), sent = [];
  page.on('request', (r) => { if (!r.url().startsWith(url) && !/^(blob|data):/.test(r.url())) sent.push(r.url()); });
  await page.getByText('They stay on your phone.').waitFor();
  assert.equal(await page.getByLabel(/your name/i).count(), 0);
  await btn(page, 'Start camera').click();
  await page.locator('body[data-camera="live"]').waitFor();
  await shoot(page);
  await mode(page, 'VIDEO').click();
  await btn(page, 'Start recording').click();
  await btn(page, 'Stop recording').waitFor();
  await page.waitForTimeout(1300);
  await btn(page, 'Stop recording').click();
  await page.locator('body[data-photos="2"]').waitFor();
  await page.reload();
  await page.locator('body[data-photos="2"]').waitFor();
  await btn(page, 'Open gallery').click();
  await page.getByText('Only on this phone').waitFor();
  await page.locator('#grid button').first().click();
  await btn(page, 'Delete video').click();
  await btn(page.getByRole('dialog').last(), 'Delete').click();
  await page.locator('body[data-photos="1"]').waitFor();
  assert.deepEqual([sent, missing], [[], []]);
});
