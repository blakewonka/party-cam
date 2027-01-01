import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer, request } from 'node:http';
import { request as secureRequest } from 'node:https';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { X509Certificate, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.ts';
import { sha256 } from '../server/secrets.ts';
import { certificate, serveBoth } from '../server/wifi.ts';

const jpeg = (size = 2000) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(size - 4)]);
const mp4 = (size = 5000) => Buffer.concat([Buffer.from('\0\0\0\x18ftypmp42'), randomBytes(size - 12)]);
const newId = () => randomBytes(16).toString('hex'), newKey = () => randomBytes(32).toString('hex');

const settings = (change) => ({ name: 'Summer party', date: '2027-07-01', welcome: 'Hi!', allowVideo: true, maxBytes: 1e9, endsAt: null, ...change });

async function serve(t, options = {}) {
  const dataDir = options.dataDir ?? mkdtempSync(join(tmpdir(), 'party-'));
  const app = createApp({ dataDir, ...options });
  const server = createServer(app.handler);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close(); app.close(); rmSync(dataDir, { recursive: true }); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { key, json, ...init } = {}) => fetch(url + path, {
    redirect: 'manual', ...init, ...(json && { body: JSON.stringify(json) }), headers: { ...init.headers, ...(key && { authorization: `Bearer ${key}` }) },
  });
  const manage = (method, path, json) => call(`/api/organizer/parties${path}`, { method, json });
  const overview = async () => (await manage('GET', '')).json();

  /** One party with its own guest and host functions. */
  async function party(change = {}) {
    const res = await manage('POST', '', { ...settings(change), open: true, ...change });
    assert.equal(res.status, 201);
    return at((await res.json()).code);
  }
  function at(code) {
    const api = `/api/host/${code}`;
    const send = (file, { id = newId(), key = newKey(), thumb = jpeg(300), ...info } = {}) => {
      const details = Buffer.from(JSON.stringify({ createdAt: 1_700_000_000_000, facing: 'user', type: 'image/jpeg', width: 3, height: 4, duration: null, guest: 'Ana', thumbSize: thumb.length, size: file.length, ...info }));
      const length = Buffer.alloc(4); length.writeUInt32BE(details.length);
      return call(`/api/party/${code}/media/${id}`, { method: 'PUT', key, body: Buffer.concat([length, details, thumb, file]) });
    };
    const list = async () => (await (await call(`${api}/media`)).json()).items;
    return { code, api, guest: `/api/party/${code}`, send, list };
  }
  return { call, manage, overview, party, at, dataDir, url };
}

test('a photo sent by a guest reaches the host unchanged', async (t) => {
  const s = await serve(t), p = await s.party(), file = jpeg(), id = newId();
  assert.equal((await p.send(file, { id })).status, 201);
  const [item] = await p.list();
  assert.deepEqual([item.id, item.guest, item.size, 'owner' in item], [id, 'Ana', 2000, false]);
  const res = await s.call(`${p.api}/media/${id}/file`);
  assert.ok(file.equals(Buffer.from(await res.arrayBuffer())));
  assert.equal((await s.call(`${p.api}/media/${id}/thumb`)).headers.get('content-type'), 'image/jpeg');
});

test('requests from other websites cannot change anything', async (t) => {
  const s = await serve(t), p = await s.party(), headers = { 'sec-fetch-site': 'cross-site' };
  assert.equal((await s.call('/api/organizer/parties', { method: 'POST', json: settings(), headers })).status, 403);
  assert.equal((await s.call(`/api/organizer/parties/${p.code}`, { method: 'DELETE', json: { name: 'Summer party' }, headers })).status, 403);
  assert.equal((await s.overview()).parties.length, 1);
});

test('sending twice keeps one copy, and ids belong to who sent them', async (t) => {
  const s = await serve(t), p = await s.party(), id = newId(), key = newKey(), file = jpeg();
  assert.equal((await p.send(file, { id, key })).status, 201);
  assert.equal((await p.send(file, { id, key })).status, 204);
  assert.equal((await p.send(jpeg(), { id })).status, 409);
  assert.equal((await s.call(`${p.guest}/media/${id}`, { method: 'DELETE', key: newKey() })).status, 403);
  assert.equal((await p.list()).length, 1);
});

test('deleted photos lose their files and stay deleted', async (t) => {
  const s = await serve(t), p = await s.party(), key = newKey(), [a, b, c] = [newId(), newId(), newId()];
  await p.send(jpeg(), { id: a, key });
  await p.send(jpeg(), { id: b, key });
  assert.equal((await s.call(`${p.guest}/media/${a}`, { method: 'DELETE', key })).status, 204);
  assert.equal((await s.call(`${p.api}/media/${b}`, { method: 'DELETE' })).status, 204);
  assert.equal((await s.call(`${p.guest}/media/${c}`, { method: 'DELETE', key })).status, 204); // before it ever arrived
  for (const id of [a, b, c]) assert.equal((await p.send(jpeg(), { id, key })).status, 204);
  assert.equal((await p.list()).length, 0);
  assert.deepEqual(readdirSync(join(s.dataDir, 'media')), []);
});

test('bad uploads are refused and leave nothing behind', async (t) => {
  const s = await serve(t), p = await s.party();
  const html = Buffer.from('<script>alert(1)</script> and more text');
  assert.equal((await p.send(html)).status, 415);
  assert.equal((await p.send(html, { type: 'video/mp4' })).status, 415);
  assert.equal((await p.send(jpeg(), { thumb: html })).status, 415);
  assert.equal((await p.send(jpeg(), { type: 'text/html' })).status, 400);
  assert.equal((await p.send(jpeg(), { guest: 'x'.repeat(41) })).status, 400);
  assert.equal((await p.send(jpeg(), { size: 26e6 })).status, 413);
  assert.equal((await p.send(jpeg(), { size: 5000 })).status, 400);
  assert.equal((await p.send(jpeg(), { size: 500 })).status, 400);
  assert.equal((await p.send(jpeg(), { id: '../../x' })).status, 410);
  assert.equal((await s.call(`${p.guest}/media/${newId()}`, { method: 'PUT', body: 'x' })).status, 401);
  for (const dir of ['media', 'incoming']) assert.deepEqual(readdirSync(join(s.dataDir, dir)), [], dir);
});

test('a lost connection leaves nothing behind and can be retried', async (t) => {
  const s = await serve(t), p = await s.party(), id = newId(), key = newKey(), file = jpeg(200_000);
  await new Promise((resolve) => {
    const req = request(`${s.url}${p.guest}/media/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${key}`, 'content-length': 300_000 } });
    req.on('error', resolve);
    const details = Buffer.from(JSON.stringify({ createdAt: 1, facing: 'user', type: 'image/jpeg', width: 1, height: 1, duration: null, guest: '', thumbSize: 300, size: file.length }));
    const length = Buffer.alloc(4); length.writeUInt32BE(details.length);
    req.write(Buffer.concat([length, details, jpeg(300), file.subarray(0, 50_000)]), () => setTimeout(() => req.destroy(new Error('gone')), 100));
  });
  await new Promise((ok) => setTimeout(ok, 200));
  assert.deepEqual(readdirSync(join(s.dataDir, 'incoming')), []);
  assert.equal((await p.send(file, { id, key })).status, 201);
});

test('full storage is reported', async (t) => {
  const s = await serve(t, { maxStorageBytes: 150e6 }), p = await s.party({ maxBytes: 100e6 }), q = await s.party({ maxBytes: 100e6 });
  const big = { type: 'video/mp4', duration: 1 };
  assert.equal((await p.send(mp4(90e6), big)).status, 201);
  assert.equal((await p.send(mp4(20e6), big)).status, 507); // this party's limit
  assert.equal((await q.send(mp4(25e6), big)).status, 201);
  assert.equal((await q.send(mp4(25e6), big)).status, 201);
  assert.equal((await q.send(mp4(25e6), big)).status, 507); // the limit for all together
});

test('videos can be played in parts', async (t) => {
  const s = await serve(t), p = await s.party(), id = newId(), file = mp4();
  assert.equal((await p.send(file, { id, type: 'video/mp4', duration: 1000 })).status, 201);
  const path = `${p.api}/media/${id}/file`;
  const part = await s.call(path, { headers: { range: 'bytes=100-199' } });
  assert.deepEqual([part.status, part.headers.get('content-range')], [206, 'bytes 100-199/5000']);
  assert.ok(file.subarray(100, 200).equals(Buffer.from(await part.arrayBuffer())));
  assert.equal((await (await s.call(path, { headers: { range: 'bytes=-10' } })).arrayBuffer()).byteLength, 10);
  assert.equal((await s.call(path, { headers: { range: 'bytes=9000-' } })).status, 416);
  assert.match((await s.call(`${path}?download`)).headers.get('content-disposition'), /party-cam-.*\.mp4/);
});

test('the list is only sent again when it changed', async (t) => {
  const s = await serve(t), p = await s.party();
  const { revision } = await (await s.call(`${p.api}/media`)).json();
  assert.equal((await s.call(`${p.api}/media?since=${revision}`)).status, 204);
  await p.send(jpeg());
  assert.equal((await s.call(`${p.api}/media?since=${revision}`)).status, 200);
});

test('download all is a valid ZIP with every file intact', async (t) => {
  const s = await serve(t), p = await s.party(), files = [jpeg(), jpeg(3000), mp4()];
  // The same second and the same start of the id, so the names would clash.
  for (const [i, file] of files.entries()) await p.send(file, { id: `abcd${newId().slice(4)}`, type: i === 2 ? 'video/mp4' : 'image/jpeg' });
  const res = await s.call(`${p.api}/download`);
  const zip = Buffer.from(await res.arrayBuffer());
  assert.equal(Number(res.headers.get('content-length')), zip.length);
  const path = join(s.dataDir, 'all.zip'), out = join(s.dataDir, 'out');
  writeFileSync(path, zip);
  execFileSync('unzip', ['-q', path, '-d', out]); // also checks every checksum
  const unpacked = readdirSync(out).map((name) => readFileSync(join(out, name)));
  assert.equal(unpacked.length, 3);
  for (const file of files) assert.ok(unpacked.some((u) => u.equals(file)));
});

test('pages are served, and nothing outside them', async (t) => {
  const distDir = mkdtempSync(join(tmpdir(), 'dist-'));
  t.after(() => rmSync(distDir, { recursive: true }));
  execFileSync('mkdir', [join(distDir, 'camera')]);
  writeFileSync(join(distDir, 'camera/index.html'), 'hi');
  const s = await serve(t, { distDir });
  assert.equal((await s.call('/camera')).headers.get('location'), '/camera/');
  const res = await s.call('/camera/');
  assert.equal(await res.text(), 'hi');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  for (const path of ['/nope', '/..%2f..%2fetc%2fpasswd', '/%2e%2e/package.json', '/camera/%00.html', '/%']) assert.ok([400, 404].includes((await s.call(path)).status), path);
});

/* ---------- Several parties ---------- */

test('one party’s code never leads to another party’s photos', async (t) => {
  const s = await serve(t), a = await s.party({ name: 'A' }), b = await s.party({ name: 'B' }), id = newId(), key = newKey();
  await a.send(jpeg(), { id, key });
  for (const path of [`/media/${id}/file`, `/media/${id}/thumb`]) assert.equal((await s.call(b.api + path)).status, 404);
  assert.equal((await s.call(`${b.api}/media/${id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await s.call(`${b.guest}/media/${id}`, { method: 'DELETE', key })).status, 403);
  assert.equal((await b.send(jpeg(), { id, key })).status, 409);
  assert.deepEqual(await b.list(), []);
  assert.equal((await a.list()).length, 1);
  for (const path of ['/media', '/download', `/media/${id}/file`]) assert.equal((await s.call(`/api/host/aaaaaaaa${path}`)).status, 410);
});

test('the overview counts per party', async (t) => {
  const s = await serve(t), a = await s.party({ name: 'A' }), b = await s.party({ name: 'B', open: false }), ana = newKey();
  await a.send(jpeg(), { key: ana });
  await a.send(mp4(), { key: ana, type: 'video/mp4', duration: 5 });
  await a.send(jpeg(3000), { guest: 'Ben' });
  const { parties, activity, usedBytes } = await s.overview();
  const [pa, pb] = [a, b].map(({ code }) => parties.find((p) => p.code === code));
  assert.deepEqual([pa.photos, pa.videos, pa.guests, pa.bytes, pa.state], [2, 1, 2, 10_000, 'open']);
  assert.deepEqual([pb.photos, pb.guests, pb.bytes, pb.lastAt, pb.state], [0, 0, 0, null, 'upcoming']);
  assert.equal(usedBytes, 10_000);
  const fromAna = activity.find((e) => e.kind === 'shared' && e.guest === 'Ana');
  assert.deepEqual([fromAna.photos, fromAna.videos, fromAna.party], [1, 1, 'A']);
  assert.equal(activity.filter((e) => e.kind === 'created').length, 2);
});

test('guests learn only what they need about a party', async (t) => {
  const s = await serve(t), a = await s.party({ name: 'A' });
  assert.deepEqual(Object.keys(await (await s.call(a.guest)).json()).sort(), ['allowVideo', 'code', 'date', 'first', 'name', 'state', 'welcome']);
  for (const code of ['aaaaaaaa', 'nope', '..%2f']) assert.equal((await s.call(`/api/party/${code}`)).status, 410);
});

test('upcoming and closed parties take no new photos, but late ones taken in time', async (t) => {
  const s = await serve(t), p = await s.party({ open: false });
  assert.equal((await p.send(jpeg())).status, 403);
  await s.manage('POST', `/${p.code}/open`);
  assert.equal((await p.send(jpeg())).status, 201);
  const before = Date.now() - 1000;
  await s.manage('POST', `/${p.code}/close`);
  assert.equal((await (await s.call(p.guest)).json()).state, 'closed');
  assert.equal((await p.send(jpeg(), { createdAt: before })).status, 201);
  assert.equal((await p.send(jpeg(), { createdAt: Date.now() + 1000 })).status, 403);
  // Ended by its end time, longer ago than late photos are accepted.
  const old = await s.party({ endsAt: Date.now() - 25 * 3600e3 });
  assert.equal((await (await s.call(old.guest)).json()).state, 'closed');
  assert.equal((await old.send(jpeg(), { createdAt: 1 })).status, 403);
  await s.manage('POST', `/${old.code}/open`);
  assert.equal((await old.send(jpeg())).status, 201);
});

test('editing keeps the link and photos; photos-only parties refuse videos', async (t) => {
  const s = await serve(t), p = await s.party();
  await p.send(jpeg());
  assert.equal((await s.manage('PUT', `/${p.code}`, settings({ name: 'Renamed', allowVideo: false }))).status, 204);
  const now = await (await s.call(p.guest)).json();
  assert.deepEqual([now.name, now.allowVideo, now.code], ['Renamed', false, p.code]);
  assert.equal((await p.send(mp4(), { type: 'video/mp4', duration: 1 })).status, 403);
  assert.equal((await p.list()).length, 1);
  for (const bad of [{ name: ' ' }, { name: 'x'.repeat(61) }, { date: '1 July' }, { maxBytes: 5 }, { maxBytes: 1e15 }, { endsAt: 'soon' }, { welcome: 7 }, { allowVideo: 'yes' }]) {
    assert.equal((await s.manage('PUT', `/${p.code}`, settings(bad))).status, 400, JSON.stringify(bad));
  }
});

test('deleting a party needs its name and removes only its photos', async (t) => {
  const s = await serve(t), a = await s.party({ name: 'A' }), b = await s.party({ name: 'B' }), kept = newId();
  await a.send(jpeg());
  await b.send(jpeg(), { id: kept });
  assert.equal((await s.manage('DELETE', `/${a.code}`, { name: 'a' })).status, 400);
  assert.equal((await s.manage('DELETE', `/${a.code}`, { name: 'A' })).status, 204);
  assert.deepEqual(readdirSync(join(s.dataDir, 'media')).sort(), [`${kept}.jpg`, `${kept}.thumb.jpg`]);
  assert.equal((await a.send(jpeg())).status, 410);
  assert.equal((await s.call(`${a.api}/media`)).status, 410);
  assert.equal((await s.overview()).parties.length, 1);
});

test('photos from before parties move into a first party, with a backup', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'party-')), id = newId(), gone = newId(), key = newKey(), file = jpeg();
  mkdirSync(join(dataDir, 'media'));
  writeFileSync(join(dataDir, 'media', `${id}.jpg`), file);
  writeFileSync(join(dataDir, 'media', `${id}.thumb.jpg`), jpeg(300));
  const old = new DatabaseSync(join(dataDir, 'party.db'));
  old.exec(`CREATE TABLE media (id TEXT PRIMARY KEY, owner TEXT NOT NULL, guest TEXT NOT NULL DEFAULT '', createdAt INTEGER NOT NULL DEFAULT 0,
    receivedAt INTEGER NOT NULL DEFAULT 0, facing TEXT, type TEXT NOT NULL DEFAULT 'image/jpeg', width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0, duration INTEGER, size INTEGER NOT NULL DEFAULT 0, crc INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL)`);
  const add = old.prepare('INSERT INTO media (id, owner, guest, createdAt, receivedAt, facing, width, height, size, crc, deleted) VALUES (?, ?, ?, 5, 6, ?, 3, 4, ?, 7, ?)');
  add.run(id, sha256(key), 'Ana', 'user', file.length, 0);
  add.run(gone, sha256(key), '', 'user', 10, 1);
  old.close();

  const s = await serve(t, { dataDir });
  const { parties } = await s.overview();
  assert.deepEqual([parties.length, parties[0].photos, parties[0].state, parties[0].first], [1, 1, 'open', true]);
  const p = s.at(parties[0].code);
  const [item] = await p.list();
  assert.deepEqual([item.id, item.guest, item.createdAt], [id, 'Ana', 5]);
  assert.ok(file.equals(Buffer.from(await (await s.call(`${p.api}/media/${id}/file`)).arrayBuffer())));
  assert.equal((await p.send(jpeg(), { id: gone, key })).status, 204); // still remembered as deleted
  assert.equal((await s.call(`${p.guest}/media/${id}`, { method: 'DELETE', key })).status, 204); // still the guest's own
  assert.ok(readdirSync(dataDir).some((name) => /^before-upgrade-.*\.db$/.test(name)));
});

test('large files can be refused before they are sent', async (t) => {
  const s = await serve(t), p = await s.party({ allowVideo: false }), q = await s.party();
  const json = { createdAt: 1, facing: 'user', type: 'video/mp4', width: 1, height: 1, duration: 1, guest: '', thumbSize: 9, size: 400e6 };
  const ask = (party, change, key = newKey()) => s.call(`${party.guest}/media/${newId()}`, { method: 'POST', key, json: { ...json, ...change } });
  assert.equal((await ask(p)).status, 403);
  assert.equal((await ask(q)).status, 204);
  assert.equal((await ask(q, { size: 600e6 })).status, 413);
  assert.equal((await ask(q, {}, '')).status, 401);
});

test('a list from when there were logins keeps everything but the passwords', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'party-')), id = newId(), key = newKey();
  let app = createApp({ dataDir });
  app.close();
  // Back to how version 1 looked.
  const old = new DatabaseSync(join(dataDir, 'party.db'));
  old.exec("DROP TABLE posters; DROP TABLE images; ALTER TABLE parties ADD COLUMN passwordHash TEXT NOT NULL DEFAULT 'secret'; CREATE TABLE sessions (hash TEXT PRIMARY KEY, scope TEXT NOT NULL, expires INTEGER NOT NULL); PRAGMA user_version = 1");
  old.prepare("INSERT INTO parties (code, name, date, welcome, status, allowVideo, maxBytes, createdAt) VALUES ('abcd2345', 'Kept', '', 'Hi', 'closed', 0, 1e9, 5)").run();
  old.prepare("INSERT INTO media (id, party, owner, guest, size) VALUES (?, 'abcd2345', ?, 'Ana', 9)").run(id, sha256(key));
  old.exec("INSERT INTO events VALUES (1, 'abcd2345', 'Kept', 'password'), (2, 'abcd2345', 'Kept', 'closed')");
  old.close();
  const s = await serve(t, { dataDir }), { parties: [party], activity } = await s.overview();
  assert.deepEqual([party.code, party.name, party.welcome, party.state, party.allowVideo, party.photos], ['abcd2345', 'Kept', 'Hi', 'closed', false, 1]);
  assert.deepEqual(activity.map((e) => e.kind).sort(), ['closed', 'shared']);
  assert.equal((await s.at('abcd2345').list())[0].id, id);
  const now = new DatabaseSync(join(dataDir, 'party.db'), { readOnly: true });
  assert.doesNotMatch(JSON.stringify(now.prepare('SELECT sql FROM sqlite_master').all()), /password|sessions/i);
  now.close();
});

/* ---------- Posters ---------- */

const qr = { id: 'qr', kind: 'qr', x: 50, y: 50, w: 56, dots: 'round', eyes: 'soft', color: '#000000', eyeColor: '#000000', background: '#ffffff', frame: 'none', frameColor: '#000000', middle: 'none', accent: '#ffd60a', image: null };
const text = { id: 't', kind: 'text', x: 50, y: 10, text: '{name}', font: 'system', bold: true, size: 10, color: '#000000', align: 'center', w: 80, lines: 2 };
const design = (change) => ({ version: 1, page: 'a4', landscape: false, background: { color: '#ffffff', image: null, dim: 0 }, items: [text, qr], ...change });
const png = Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG\r\n\x1a\n'), randomBytes(100)]);

test('a design is kept per party', async (t) => {
  const s = await serve(t), a = await s.party(), b = await s.party();
  const at = (p) => `/${p.code}/poster`, read = async (p) => (await (await s.manage('GET', at(p))).json()).design;
  assert.equal(await read(a), null);
  assert.equal((await s.manage('PUT', at(a), design())).status, 204);
  assert.deepEqual(await read(a), design());
  assert.equal(await read(b), null);
  assert.equal((await s.manage('PUT', at(a), design({ landscape: true }))).status, 204);
  assert.equal((await read(a)).landscape, true);
});

test('damaged or dangerous designs are refused, and extras are dropped', async (t) => {
  const s = await serve(t), p = await s.party(), put = (d) => s.manage('PUT', `/${p.code}/poster`, d);
  const withText = (change) => design({ items: [{ ...text, ...change }, qr] }), withQr = (change) => design({ items: [{ ...qr, ...change }] });
  for (const bad of [
    {}, design({ version: 2 }), design({ page: 'a0' }), design({ items: [text] }), design({ items: [qr, { ...qr, id: 'two' }] }), design({ items: [qr, qr] }), design({ items: [null, qr] }),
    design({ background: { color: 'url(x)', image: null, dim: 0 } }), design({ background: { color: '#ffffff', image: '../../etc', dim: 0 } }),
    withText({ color: 'red;}' }), withText({ size: 1e9 }), withText({ x: -1 }), withText({ text: 'x'.repeat(501) }), withText({ font: 'constructor' }), withText({ kind: 'script' }), withText({ size: null }),
    withQr({ w: 10 }), withQr({ middle: 'image' }),
  ]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad).slice(0, 200));
  assert.equal((await put(withText({ onload: 'alert(1)' }))).status, 204);
  assert.deepEqual((await (await s.manage('GET', `/${p.code}/poster`)).json()).design, design());
});

test('poster images belong to one party, are real images and go with it', async (t) => {
  const s = await serve(t), a = await s.party({ name: 'A' }), b = await s.party({ name: 'B' });
  const upload = (body, type = 'image/png', p = a) => s.call(`/api/organizer/parties/${p.code}/images`, { method: 'POST', body, headers: { 'content-type': type } });
  assert.equal((await upload(Buffer.from('<svg onload=alert(1)></svg>'))).status, 415);
  assert.equal((await upload(png, 'image/svg+xml')).status, 415);
  assert.equal((await upload(Buffer.alloc(11e6))).status, 413);
  const { id } = await (await upload(png)).json(), got = await s.manage('GET', `/${a.code}/images/${id}`);
  assert.ok(png.equals(Buffer.from(await got.arrayBuffer())));
  assert.match(got.headers.get('content-security-policy'), /sandbox/);
  assert.equal((await s.manage('GET', `/${b.code}/images/${id}`)).status, 404);

  await s.manage('PUT', `/${a.code}/poster`, design({ background: { color: '#ffffff', image: id, dim: 20 } }));
  const copied = (await (await s.manage('POST', `/${b.code}/poster/copy`, { from: a.code })).json()).design;
  assert.notEqual(copied.background.image, id);
  assert.equal((await s.manage('DELETE', `/${a.code}`, { name: 'A' })).status, 204);
  assert.deepEqual(readdirSync(join(s.dataDir, 'images')), [copied.background.image]);
  assert.equal((await s.manage('GET', `/${b.code}/images/${copied.background.image}`)).status, 200);
});

test('on Wi-Fi, one port serves securely and sends http visitors there', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'wifi-')), server = serveBoth((req, res) => { let size = 0; req.on('data', (d) => { size += d.length; }).on('end', () => res.end(String(size))); }, certificate(dataDir, '127.0.0.1'));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.close(); rmSync(dataDir, { recursive: true }); });
  const host = `127.0.0.1:${server.address().port}`;
  const plain = await fetch(`http://${host}/camera/abcd2345?x=1`, { redirect: 'manual' });
  assert.deepEqual([plain.status, plain.headers.get('location')], [302, `https://${host}/camera/abcd2345?x=1`]);
  // What a phone is asked to trust: offered without the warning, limited to this address, its key gone.
  const given = await fetch(`http://${host}/trust/certificate.crt`), ca = Buffer.from(await given.arrayBuffer());
  assert.equal(given.headers.get('content-type'), 'application/x-x509-ca-cert');
  assert.deepEqual(readdirSync(join(dataDir, 'wifi')).sort(), ['ca.pem', 'cert.pem', 'key.pem']);
  const trusted = new X509Certificate(ca).toString();
  assert.match(execFileSync('openssl', ['x509', '-noout', '-text'], { input: trusted }).toString(), /Permitted:\s+IP:127\.0\.0\.1/);
  const body = randomBytes(3_000_000); // arrives in many pieces
  const answer = await new Promise((ok, no) => {
    const req = secureRequest(`https://${host}/`, { method: 'PUT', ca: trusted, agent: false }, (res) => { let text = ''; res.on('data', (d) => { text += d; }).on('end', () => ok(text)); });
    req.on('error', no).end(body);
  });
  assert.equal(answer, '3000000');
});
