import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer, request } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createApp } from '../server/app.ts';

const jpeg = (size = 2000) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(size - 4)]);
const mp4 = (size = 5000) => Buffer.concat([Buffer.from('\0\0\0\x18ftypmp42'), randomBytes(size - 12)]);
const newId = () => randomBytes(16).toString('hex'), newKey = () => randomBytes(32).toString('hex');

async function serve(t, options = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'party-'));
  const app = createApp({ dataDir, password: 'right-password', ...options });
  const server = createServer(app.handler);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close(); app.close(); rmSync(dataDir, { recursive: true }); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { cookie, key, ...init } = {}) => fetch(url + path, {
    redirect: 'manual', ...init, headers: { ...init.headers, ...(cookie && { cookie }), ...(key && { authorization: `Bearer ${key}` }) },
  });
  const login = async (password = 'right-password') => {
    const res = await call('/api/host/login', { method: 'POST', body: JSON.stringify({ password }) });
    return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0], full: res.headers.get('set-cookie') };
  };
  const send = (file, { id = newId(), key = newKey(), thumb = jpeg(300), ...info } = {}) => {
    const details = Buffer.from(JSON.stringify({ createdAt: 1_700_000_000_000, facing: 'user', type: 'image/jpeg', width: 3, height: 4, duration: null, guest: 'Ana', thumbSize: thumb.length, size: file.length, ...info }));
    const length = Buffer.alloc(4); length.writeUInt32BE(details.length);
    return call(`/api/media/${id}`, { method: 'PUT', key, body: Buffer.concat([length, details, thumb, file]) });
  };
  const list = async (cookie) => (await (await call('/api/host/media', { cookie })).json()).items;
  return { call, login, send, list, dataDir, url };
}

test('a photo sent by a guest reaches the host unchanged', async (t) => {
  const s = await serve(t), file = jpeg(), id = newId();
  assert.equal((await s.send(file, { id })).status, 201);
  const { cookie } = await s.login();
  const [item] = await s.list(cookie);
  assert.deepEqual([item.id, item.guest, item.size, 'owner' in item], [id, 'Ana', 2000, false]);
  const res = await s.call(`/api/host/media/${id}/file`, { cookie });
  assert.ok(file.equals(Buffer.from(await res.arrayBuffer())));
  assert.equal((await s.call(`/api/host/media/${id}/thumb`, { cookie })).headers.get('content-type'), 'image/jpeg');
});

test('nobody sees photos without logging in', async (t) => {
  const s = await serve(t), id = newId(), key = newKey();
  await s.send(jpeg(), { id, key });
  for (const path of ['/api/host/media', `/api/host/media/${id}/file`, `/api/host/media/${id}/thumb`, '/api/host/download']) {
    assert.equal((await s.call(path)).status, 401, path);
    assert.equal((await s.call(path, { key })).status, 401, path);
    assert.equal((await s.call(path, { cookie: `host=${newKey()}` })).status, 401, path);
  }
  assert.equal((await s.call(`/api/host/media/${id}`, { method: 'DELETE' })).status, 401);
});

test('login: wrong passwords are refused and then blocked; logging out ends the session', async (t) => {
  const s = await serve(t);
  const good = await s.login();
  assert.equal(good.status, 204);
  assert.match(good.full, /HttpOnly; SameSite=Strict/);
  await s.call('/api/host/logout', { method: 'POST', cookie: good.cookie });
  assert.equal((await s.call('/api/host/media', { cookie: good.cookie })).status, 401);
  for (let i = 0; i < 10; i++) assert.equal((await s.login('wrong')).status, 403);
  assert.equal((await s.login()).status, 429);
});

test('requests from other websites cannot change anything', async (t) => {
  const s = await serve(t);
  const res = await s.call('/api/host/login', { method: 'POST', body: '{"password":"right-password"}', headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(res.status, 403);
});

test('sending twice keeps one copy, and ids belong to who sent them', async (t) => {
  const s = await serve(t), id = newId(), key = newKey(), file = jpeg();
  assert.equal((await s.send(file, { id, key })).status, 201);
  assert.equal((await s.send(file, { id, key })).status, 204);
  assert.equal((await s.send(jpeg(), { id })).status, 409);
  assert.equal((await s.call(`/api/media/${id}`, { method: 'DELETE', key: newKey() })).status, 403);
  assert.equal((await s.list((await s.login()).cookie)).length, 1);
});

test('deleted photos lose their files and stay deleted', async (t) => {
  const s = await serve(t), key = newKey(), [a, b, c] = [newId(), newId(), newId()];
  const { cookie } = await s.login();
  await s.send(jpeg(), { id: a, key });
  await s.send(jpeg(), { id: b, key });
  assert.equal((await s.call(`/api/media/${a}`, { method: 'DELETE', key })).status, 204);
  assert.equal((await s.call(`/api/host/media/${b}`, { method: 'DELETE', cookie })).status, 204);
  assert.equal((await s.call(`/api/media/${c}`, { method: 'DELETE', key })).status, 204); // before it ever arrived
  for (const id of [a, b, c]) assert.equal((await s.send(jpeg(), { id, key })).status, 204);
  assert.equal((await s.list(cookie)).length, 0);
  assert.deepEqual(readdirSync(join(s.dataDir, 'media')), []);
});

test('bad uploads are refused and leave nothing behind', async (t) => {
  const s = await serve(t);
  const html = Buffer.from('<script>alert(1)</script> and more text');
  assert.equal((await s.send(html)).status, 415);
  assert.equal((await s.send(html, { type: 'video/mp4' })).status, 415);
  assert.equal((await s.send(jpeg(), { thumb: html })).status, 415);
  assert.equal((await s.send(jpeg(), { type: 'text/html' })).status, 400);
  assert.equal((await s.send(jpeg(), { guest: 'x'.repeat(41) })).status, 400);
  assert.equal((await s.send(jpeg(), { size: 26e6 })).status, 413);
  assert.equal((await s.send(jpeg(), { size: 5000 })).status, 400);
  assert.equal((await s.send(jpeg(), { size: 500 })).status, 400);
  assert.equal((await s.send(jpeg(), { id: '../../x' })).status, 404);
  assert.equal((await s.call(`/api/media/${newId()}`, { method: 'PUT', body: 'x' })).status, 401);
  for (const dir of ['media', 'incoming']) assert.deepEqual(readdirSync(join(s.dataDir, dir)), [], dir);
});

test('a lost connection leaves nothing behind and can be retried', async (t) => {
  const s = await serve(t), id = newId(), key = newKey(), file = jpeg(200_000);
  await new Promise((resolve) => {
    const req = request(`${s.url}/api/media/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${key}`, 'content-length': 300_000 } });
    req.on('error', resolve);
    const details = Buffer.from(JSON.stringify({ createdAt: 1, facing: 'user', type: 'image/jpeg', width: 1, height: 1, duration: null, guest: '', thumbSize: 300, size: file.length }));
    const length = Buffer.alloc(4); length.writeUInt32BE(details.length);
    req.write(Buffer.concat([length, details, jpeg(300), file.subarray(0, 50_000)]), () => setTimeout(() => req.destroy(new Error('gone')), 100));
  });
  await new Promise((ok) => setTimeout(ok, 200));
  assert.deepEqual(readdirSync(join(s.dataDir, 'incoming')), []);
  assert.equal((await s.send(file, { id, key })).status, 201);
});

test('full storage is reported', async (t) => {
  const s = await serve(t, { maxStorageBytes: 3000 });
  assert.equal((await s.send(jpeg())).status, 201);
  assert.equal((await s.send(jpeg())).status, 507);
});

test('videos can be played in parts', async (t) => {
  const s = await serve(t), id = newId(), file = mp4();
  assert.equal((await s.send(file, { id, type: 'video/mp4', duration: 1000 })).status, 201);
  const { cookie } = await s.login(), path = `/api/host/media/${id}/file`;
  const part = await s.call(path, { cookie, headers: { range: 'bytes=100-199' } });
  assert.deepEqual([part.status, part.headers.get('content-range')], [206, 'bytes 100-199/5000']);
  assert.ok(file.subarray(100, 200).equals(Buffer.from(await part.arrayBuffer())));
  assert.equal((await (await s.call(path, { cookie, headers: { range: 'bytes=-10' } })).arrayBuffer()).byteLength, 10);
  assert.equal((await s.call(path, { cookie, headers: { range: 'bytes=9000-' } })).status, 416);
  assert.match((await s.call(`${path}?download`, { cookie })).headers.get('content-disposition'), /party-cam-.*\.mp4/);
});

test('the list is only sent again when it changed', async (t) => {
  const s = await serve(t), { cookie } = await s.login();
  const { revision } = await (await s.call('/api/host/media', { cookie })).json();
  assert.equal((await s.call(`/api/host/media?since=${revision}`, { cookie })).status, 204);
  await s.send(jpeg());
  assert.equal((await s.call(`/api/host/media?since=${revision}`, { cookie })).status, 200);
});

test('download all is a valid ZIP with every file intact', async (t) => {
  const s = await serve(t), files = [jpeg(), jpeg(3000), mp4()];
  // The same second and the same start of the id, so the names would clash.
  for (const [i, file] of files.entries()) await s.send(file, { id: `abcd${newId().slice(4)}`, type: i === 2 ? 'video/mp4' : 'image/jpeg' });
  const res = await s.call('/api/host/download', { cookie: (await s.login()).cookie });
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
