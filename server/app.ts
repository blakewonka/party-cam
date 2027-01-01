// The API. Guests can send and take back their own photos; only the host can look.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, rm, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { crc32 } from 'node:zlib';
import { EXTENSIONS, MAX_NAME_LENGTH, MAX_THUMB_BYTES, maxBytes, mediaName, type HostItem, type MediaType, type UploadInfo } from '../src/shared/media.ts';
import { Store } from './store.ts';
import { zip, zipSize, type ZipEntry } from './zip.ts';

export interface AppOptions {
  dataDir: string;
  password: string;
  /** The built pages; leave out when something else serves them. */
  distDir?: string;
  maxStorageBytes?: number;
  /** Only behind a proxy that sets X-Forwarded-For and -Proto itself. */
  trustProxy?: boolean;
}

const SESSION_MS = 7 * 24 * 3600e3;
const MAX_INFO_BYTES = 4096;
const KEEP_FREE_BYTES = 500e6;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};
const PAGE_POLICY = "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
const sha256 = (text: string) => createHash('sha256').update(text).digest();

/** Allows `limit` events per key in each window. */
function limiter(limit: number, windowMs: number) {
  const seen = new Map<string, { count: number; until: number }>();
  const current = (key: string) => {
    const now = Date.now();
    if (seen.size > 5000) for (const [k, v] of seen) if (v.until < now) seen.delete(k);
    let entry = seen.get(key);
    if (!entry || entry.until < now) seen.set(key, entry = { count: 0, until: now + windowMs });
    return entry;
  };
  return { blocked: (key: string) => current(key).count >= limit, hit: (key: string) => { current(key).count++; }, clear: (key: string) => { seen.delete(key); } };
}

/** Reads a request body piece by piece: first exact amounts, then the rest. */
class Body {
  #source: AsyncIterator<Buffer>;
  #left: Buffer = Buffer.alloc(0);
  constructor(req: IncomingMessage) { this.#source = req[Symbol.asyncIterator](); }
  async take(size: number) {
    const parts = [this.#left];
    let length = this.#left.length;
    while (length < size) {
      const { value, done } = await this.#source.next();
      if (done) throw new HttpError(400, 'The upload is incomplete');
      parts.push(value);
      length += value.length;
    }
    const all = Buffer.concat(parts);
    this.#left = all.subarray(size);
    return all.subarray(0, size);
  }
  async* rest() {
    if (this.#left.length) yield this.#left;
    for (;;) {
      const { value, done } = await this.#source.next();
      if (done) return;
      yield value;
    }
  }
}

const whole = (value: unknown, max: number): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;

function checkInfo(text: string): UploadInfo {
  let info: UploadInfo;
  try { info = JSON.parse(text); } catch { throw new HttpError(400, 'Unreadable details'); }
  const ok = info && Object.hasOwn(EXTENSIONS, info.type) && (info.facing === 'user' || info.facing === 'environment')
    && whole(info.createdAt, 8.64e15) && whole(info.width, 20000) && whole(info.height, 20000) && (info.duration === null || whole(info.duration, 24 * 3600e3))
    && typeof info.guest === 'string' && info.guest.length <= MAX_NAME_LENGTH && whole(info.thumbSize, MAX_THUMB_BYTES) && whole(info.size, Number.MAX_SAFE_INTEGER) && info.size > 0;
  if (!ok) throw new HttpError(400, 'Invalid details');
  if (info.size > maxBytes(info.type)) throw new HttpError(413, 'This file is too large');
  return info;
}

const isJpeg = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
/** The contents must match the claimed type: the host's browser is going to open them. */
function looksLike(type: MediaType, start: Buffer) {
  if (type === 'image/jpeg') return isJpeg(start);
  return type === 'video/mp4' ? start.toString('latin1', 4, 8) === 'ftyp' : start.readUInt32BE(0) === 0x1a45dfa3;
}

export function createApp({ dataDir, password, distDir, maxStorageBytes = 20e9, trustProxy = false }: AppOptions) {
  if (!password) throw new Error('A host password is required');
  const store = new Store(dataDir);
  const logins = limiter(10, 15 * 60e3);
  const uploads = limiter(1500, 10 * 60e3); // generous: a whole party can share one address
  const passwordHash = sha256(password);

  const address = (req: IncomingMessage) => {
    const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : '';
    return forwarded || req.socket.remoteAddress || '';
  };
  const secure = (req: IncomingMessage) => (trustProxy && req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
  const sessionHash = (req: IncomingMessage) => {
    const token = /(?:^|;\s*)host=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    return token && sha256(token).toString('hex');
  };
  const isHost = (req: IncomingMessage) => { const hash = sessionHash(req); return !!hash && store.hasSession(hash); };
  const requireHost = (req: IncomingMessage) => { if (!isHost(req)) throw new HttpError(401, 'Log in first'); };
  const owner = (req: IncomingMessage) => {
    const token = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization ?? '')?.[1];
    return token && sha256(token).toString('hex');
  };
  const json = (res: ServerResponse, status: number, value: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value));
  };
  const done = (res: ServerResponse) => { res.writeHead(204, { 'cache-control': 'no-store' }).end(); };

  async function login(req: IncomingMessage, res: ServerResponse) {
    const from = address(req);
    if (logins.blocked(from)) throw new HttpError(429, 'Too many tries. Wait 15 minutes and try again.');
    if (Number(req.headers['content-length'] ?? Infinity) > 2000) throw new HttpError(413, 'Too long');
    let given: unknown;
    try { given = JSON.parse((await new Body(req).take(Number(req.headers['content-length']))).toString()).password; } catch { /* treated as wrong */ }
    if (typeof given !== 'string' || !timingSafeEqual(sha256(given), passwordHash)) {
      logins.hit(from);
      throw new HttpError(403, 'That password isn’t right.');
    }
    logins.clear(from);
    const token = randomBytes(32).toString('hex');
    store.addSession(sha256(token).toString('hex'), Date.now() + SESSION_MS);
    res.setHeader('set-cookie', `host=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}${secure(req)}`);
    done(res);
  }

  /** Body: 4-byte length of the details, the details as JSON, the thumbnail, the file. */
  async function receive(req: IncomingMessage, res: ServerResponse, id: string) {
    const sender = owner(req);
    if (!sender) throw new HttpError(401, 'Missing guest key');
    const known = store.find(id);
    if (known && known.owner !== sender) throw new HttpError(409, 'That id is taken');
    if (known) return skip(req, res); // sent before, or deleted since
    const from = address(req);
    if (uploads.blocked(from)) throw new HttpError(429, 'Too many uploads');
    uploads.hit(from);

    const body = new Body(req);
    const infoSize = (await body.take(4)).readUInt32BE(0);
    if (infoSize > MAX_INFO_BYTES) throw new HttpError(400, 'Invalid details');
    const info = checkInfo((await body.take(infoSize)).toString());
    if (store.usedBytes() + info.size > maxStorageBytes || store.freeBytes() - info.size < KEEP_FREE_BYTES) throw new HttpError(507, 'The host’s storage is full');

    const name = randomBytes(12).toString('hex'), file = store.incomingPath(name), thumb = store.incomingPath(`${name}.thumb`);
    try {
      const picture = await body.take(info.thumbSize);
      if (!isJpeg(picture)) throw new HttpError(415, 'The thumbnail isn’t a JPEG');
      await using thumbFile = await open(thumb, 'wx');
      await thumbFile.writeFile(picture);
      await using mediaFile = await open(file, 'wx');
      const start = await body.take(Math.min(16, info.size));
      if (!looksLike(info.type, Buffer.concat([start, Buffer.alloc(16)]))) throw new HttpError(415, 'The file isn’t what it says it is');
      await mediaFile.write(start);
      let size = start.length, crc = crc32(start);
      for await (const chunk of body.rest()) {
        size += chunk.length;
        if (size > info.size) throw new HttpError(400, 'The upload is longer than it said');
        crc = crc32(chunk, crc);
        await mediaFile.write(chunk);
      }
      if (size !== info.size) throw new HttpError(400, 'The upload is incomplete');
      await store.add(id, sender, { ...info, guest: info.guest.trim() }, crc, file, thumb);
    } finally {
      await Promise.all([rm(file, { force: true }), rm(thumb, { force: true })]);
    }
    json(res, 201, {});
  }

  function skip(req: IncomingMessage, res: ServerResponse) { req.resume(); done(res); }

  async function sendFile(req: IncomingMessage, res: ServerResponse, path: string, size: number, headers: Record<string, string>) {
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    let start = 0, end = size - 1;
    if (range && (range[1] || range[2])) {
      if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); } else start = Math.max(0, size - Number(range[2]));
      if (start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }).end(); return; }
      headers['content-range'] = `bytes ${start}-${end}/${size}`;
    }
    res.writeHead(headers['content-range'] ? 206 : 200, { ...headers, 'accept-ranges': 'bytes', 'content-length': end - start + 1 });
    if (req.method === 'HEAD') { res.end(); return; }
    await pipeline(createReadStream(path, { start, end }), res);
  }

  const MEDIA_HEADERS = { 'cache-control': 'private, max-age=86400', 'content-security-policy': "sandbox; default-src 'none'" };

  async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
    const { method = 'GET' } = req;
    const site = req.headers['sec-fetch-site'];
    if (method !== 'GET' && method !== 'HEAD' && site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'Not from this site');
    const route = `${method} ${url.pathname.replace(/^\/api/, '')}`;

    const media = /^(PUT|DELETE) \/media\/([0-9a-f]{32})$/.exec(route);
    if (media?.[1] === 'PUT') return receive(req, res, media[2]);
    if (media) {
      const sender = owner(req), known = store.find(media[2]);
      if (!sender) throw new HttpError(401, 'Missing guest key');
      if (known && known.owner !== sender) throw new HttpError(403, 'Not yours');
      await store.remove(media[2], sender);
      return done(res);
    }

    if (route === 'POST /host/login') return login(req, res);
    if (route === 'POST /host/logout') {
      const hash = sessionHash(req);
      if (hash) store.removeSession(hash);
      res.setHeader('set-cookie', `host=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure(req)}`);
      return done(res);
    }

    requireHost(req);
    if (route === 'GET /host/media') {
      if (url.searchParams.get('since') === String(store.revision)) return done(res);
      const items: HostItem[] = store.list().map(({ crc: _crc, ...item }) => item);
      return json(res, 200, { revision: store.revision, items });
    }
    if (route === 'GET /host/download') {
      const entries: ZipEntry[] = store.list().reverse().map((item) => ({
        name: mediaName(item), path: store.filePath(item), size: item.size, crc: item.crc, date: new Date(item.createdAt),
      }));
      // Two photos can only share a name if they share a second and the start of an id.
      const used = new Set<string>();
      for (const e of entries) { for (let n = 2, plain = e.name; used.has(e.name); n++) e.name = plain.replace(/(\.\w+)$/, `-${n}$1`); used.add(e.name); }
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': zipSize(entries), 'content-disposition': 'attachment; filename="party-cam.zip"', 'cache-control': 'no-store' });
      return pipeline(Readable.from(zip(entries)), res);
    }
    const one = /^(GET|HEAD|DELETE) \/host\/media\/([0-9a-f]{32})(\/file|\/thumb)?$/.exec(route);
    const item = one && store.get(one[2]);
    if (!item) throw new HttpError(404, 'Not found');
    if (one[1] === 'DELETE' && !one[3]) { await store.remove(item.id); return done(res); }
    if (one[3] === '/thumb') return sendFile(req, res, store.thumbPath(item.id), (await stat(store.thumbPath(item.id))).size, { ...MEDIA_HEADERS, 'content-type': 'image/jpeg' });
    if (one[3] === '/file') {
      const headers: Record<string, string> = { ...MEDIA_HEADERS, 'content-type': item.type };
      if (url.searchParams.has('download')) headers['content-disposition'] = `attachment; filename="${mediaName(item)}"`;
      return sendFile(req, res, store.filePath(item), item.size, headers);
    }
    throw new HttpError(404, 'Not found');
  }

  async function page(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!distDir || (req.method !== 'GET' && req.method !== 'HEAD')) throw new HttpError(404, 'Not found');
    let path: string;
    try { path = normalize(decodeURIComponent(url.pathname)); } catch { throw new HttpError(400, 'Bad address'); }
    if (path.includes('\0')) throw new HttpError(400, 'Bad address');
    if (!path.endsWith('/') && !extname(path)) {
      // /camera goes to /camera/
      if (!(await stat(join(distDir, path, 'index.html')).catch(() => null))) throw new HttpError(404, 'Not found');
      res.writeHead(302, { location: `${path}/` }).end();
      return;
    }
    const file = join(distDir, path.endsWith('/') ? join(path, 'index.html') : path);
    const type = TYPES[extname(file)], info = type && await stat(file).catch(() => null);
    if (!info || !info.isFile()) throw new HttpError(404, 'Not found');
    const headers: Record<string, string> = { 'content-type': type, 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
    if (extname(file) === '.html') headers['content-security-policy'] = PAGE_POLICY;
    return sendFile(req, res, file, info.size, headers);
  }

  async function handler(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      await (url.pathname.startsWith('/api/') ? api(req, res, url) : page(req, res, url));
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      const gone = req.destroyed && !req.complete; // the phone lost its connection
      if (status === 500 && !gone && (error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(error);
      if (res.headersSent || gone) { res.destroy(); return; }
      // Read small leftovers so the browser sees the answer; hang up on big ones.
      if (!req.complete) { if (Number(req.headers['content-length'] ?? Infinity) < 30e6) req.resume(); else res.setHeader('connection', 'close'); }
      json(res, status, { error: error instanceof HttpError ? error.message : 'Something went wrong' });
    }
  }

  return { handler, close: () => store.close() };
}
