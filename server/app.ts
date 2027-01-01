// The API. Guests can send and take back their own photos, hosts see their own party, the organizer runs them all.
import { randomBytes } from 'node:crypto';
import { open, rm, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import { EXTENSIONS, MAX_NAME_LENGTH, MAX_THUMB_BYTES, isVideoType, maxBytes, mediaName, type HostItem, type MediaType, type UploadInfo } from '../src/shared/media.ts';
import { CODE_PATTERN, GRACE_MS, MAX_PARTY_NAME, MAX_WELCOME, MIN_PARTY_BYTES, type Overview, type PartyInfo, type PartySettings } from '../src/shared/party.ts';
import { Body, HttpError, done, json, limiter, readJson, sendFile } from './http.ts';
import { checkPassword, hashPassword, newPassword, newToken, sha256 } from './secrets.ts';
import { Store, type Party } from './store.ts';
import { zip, zipSize, type ZipEntry } from './zip.ts';

export interface AppOptions {
  dataDir: string;
  organizerPassword: string;
  /** Protects the first party, if there are photos from before there were several. */
  firstHostPassword?: string;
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

const DATE = /^(\d{4}-\d{2}-\d{2})?$/;
function checkSettings(given: Record<string, unknown>, storageLimit: number): PartySettings {
  const { allowVideo, maxBytes: limit, endsAt } = given;
  const text = (key: string, max: number) => {
    const value = given[key];
    if (typeof value !== 'string' || value.trim().length > max) throw new HttpError(400, 'Invalid details');
    return value.trim();
  };
  const name = text('name', MAX_PARTY_NAME), date = text('date', 10), welcome = text('welcome', MAX_WELCOME);
  if (!name) throw new HttpError(400, 'Give the party a name.');
  if (!DATE.test(date) || typeof allowVideo !== 'boolean' || !(endsAt === null || whole(endsAt, 8.64e15))) throw new HttpError(400, 'Invalid details');
  if (!whole(limit, Number.MAX_SAFE_INTEGER) || limit < MIN_PARTY_BYTES) throw new HttpError(400, 'The storage limit is too small.');
  if (limit > storageLimit) throw new HttpError(400, `The storage limit can’t be more than ${storageLimit / 1e9} GB, the limit for all parties together.`);
  return { name, date, welcome, allowVideo, maxBytes: limit, endsAt };
}

const publicInfo = ({ code, name, date, welcome, state, allowVideo, first }: Party): PartyInfo => ({ code, name, date, welcome, state, allowVideo, first });

/** The page behind an address: /camera/party-code and /host-dashboard/party-code are one page each. */
export function pageFor(path: string) {
  const [, page, code] = /^(\/(?:camera|host-dashboard)\/)([^/.]+)\/?$/.exec(path) ?? [];
  return page && CODE_PATTERN.test(code) ? page : path;
}

export async function createApp({ dataDir, organizerPassword, firstHostPassword, distDir, maxStorageBytes = 20e9, trustProxy = false }: AppOptions) {
  if (!organizerPassword) throw new Error('An organizer password is required');
  const store = new Store(dataDir, firstHostPassword ? await hashPassword(firstHostPassword) : null);
  const organizerHash = await hashPassword(organizerPassword);
  const noHash = await hashPassword(newToken()); // compared for unknown parties, so they take as long
  const logins = limiter(10, 15 * 60e3);
  const uploads = limiter(1500, 10 * 60e3); // generous: a whole party can share one address

  const address = (req: IncomingMessage) => {
    const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : '';
    return forwarded || req.socket.remoteAddress || '';
  };
  const secure = (req: IncomingMessage) => (trustProxy && req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');

  /** Scope is a party's code, or 'organizer'. Each has its own cookie. */
  const sessionHash = (req: IncomingMessage, scope: string) => {
    const token = new RegExp(`(?:^|;\\s*)${scope === 'organizer' ? scope : `host_${scope}`}=([0-9a-f]{64})(?:;|$)`).exec(req.headers.cookie ?? '')?.[1];
    return token && sha256(token);
  };
  const isLoggedIn = (req: IncomingMessage, scope: string) => { const hash = sessionHash(req, scope); return !!hash && store.hasSession(hash, scope); };
  const cookie = (req: IncomingMessage, scope: string, value: string, seconds: number) =>
    `${scope === 'organizer' ? scope : `host_${scope}`}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure(req)}`;

  async function login(req: IncomingMessage, res: ServerResponse, scope: string, passwordHash: string) {
    const key = `${address(req)} ${scope}`;
    if (logins.blocked(key)) throw new HttpError(429, 'Too many tries. Wait 15 minutes and try again.');
    logins.hit(key); // counted first, so many at once don't slip through
    const { password } = await readJson(req);
    if (typeof password !== 'string' || password.length > 200 || !(await checkPassword(password, passwordHash))) throw new HttpError(403, 'That password isn’t right.');
    logins.clear(key);
    const token = newToken();
    store.addSession(sha256(token), scope, Date.now() + SESSION_MS);
    res.setHeader('set-cookie', cookie(req, scope, token, SESSION_MS / 1000));
    done(res);
  }
  function logout(req: IncomingMessage, res: ServerResponse, scope: string) {
    const hash = sessionHash(req, scope);
    if (hash) store.removeSession(hash);
    res.setHeader('set-cookie', cookie(req, scope, '', 0));
    done(res);
  }

  const owner = (req: IncomingMessage) => {
    const token = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization ?? '')?.[1];
    return token && sha256(token);
  };

  /** The party with this code. Phones give up on 410, where a 404 could be a passing problem. */
  function partyFor(code: string) {
    const party = store.party(code);
    if (!party) throw new HttpError(410, 'There’s no party with this code.');
    return party;
  }

  /** Throws if this party doesn't take this photo or video now. */
  function admit(party: Party, info: UploadInfo) {
    if (party.state === 'upcoming') throw new HttpError(403, 'The party hasn’t started yet.');
    // Photos taken in time may still be on their way, for example from phones without a connection.
    if (party.state === 'closed' && (Date.now() > party.closedAt! + GRACE_MS || info.createdAt > party.closedAt!)) throw new HttpError(403, 'The party is over.');
    if (isVideoType(info.type) && !party.allowVideo) throw new HttpError(403, 'This party is for photos only.');
    if (store.usedBytes(party.code) + info.size > party.maxBytes) throw new HttpError(507, 'The party’s storage is full');
    if (store.usedBytes() + info.size > maxStorageBytes || store.freeBytes() - info.size < KEEP_FREE_BYTES) throw new HttpError(507, 'The storage is full');
  }

  /** Body: 4-byte length of the details, the details as JSON, the thumbnail, the file. */
  async function receive(req: IncomingMessage, res: ServerResponse, party: Party, id: string) {
    const sender = owner(req);
    if (!sender) throw new HttpError(401, 'Missing guest key');
    const known = store.find(id);
    if (known && (known.owner !== sender || known.party !== party.code)) throw new HttpError(409, 'That id is taken');
    if (known) return skip(req, res); // sent before, or deleted since
    const from = address(req);
    if (uploads.blocked(from)) throw new HttpError(429, 'Too many uploads');
    uploads.hit(from);

    const body = new Body(req);
    const infoSize = (await body.take(4)).readUInt32BE(0);
    if (infoSize > MAX_INFO_BYTES) throw new HttpError(400, 'Invalid details');
    const info = checkInfo((await body.take(infoSize)).toString());
    admit(party, info);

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
      await store.add(party.code, id, sender, { ...info, guest: info.guest.trim() }, crc, file, thumb);
    } finally {
      await Promise.all([rm(file, { force: true }), rm(thumb, { force: true })]);
    }
    json(res, 201, {});
  }

  function skip(req: IncomingMessage, res: ServerResponse) { req.resume(); done(res); }

  const MEDIA_HEADERS = { 'cache-control': 'private, max-age=86400', 'content-security-policy': "sandbox; default-src 'none'" };

  async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
    const { method = 'GET' } = req;
    const site = req.headers['sec-fetch-site'];
    if (method !== 'GET' && method !== 'HEAD' && site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'Not from this site');
    const path = url.pathname.slice('/api'.length);

    const guest = /^\/party\/([^/]+)(?:\/media\/([0-9a-f]{32}))?$/.exec(path);
    if (guest) {
      if (!CODE_PATTERN.test(guest[1])) throw new HttpError(410, 'There’s no party with this code.');
      const party = partyFor(guest[1]), id = guest[2];
      if (!id && method === 'GET') return json(res, 200, publicInfo(party));
      if (id && method === 'PUT') return receive(req, res, party, id);
      // Asked before sending something large: an answer in the middle of that could get lost.
      if (id && method === 'POST') {
        if (!owner(req)) throw new HttpError(401, 'Missing guest key');
        admit(party, checkInfo(JSON.stringify(await readJson(req))));
        return done(res);
      }
      if (id && method === 'DELETE') {
        const sender = owner(req), known = store.find(id);
        if (!sender) throw new HttpError(401, 'Missing guest key');
        if (known && (known.owner !== sender || known.party !== party.code)) throw new HttpError(403, 'Not yours');
        await store.remove(party.code, id, sender);
        return done(res);
      }
      throw new HttpError(404, 'Not found');
    }

    const host = /^\/host\/([^/]+)(\/.*)$/.exec(path);
    if (host) return hostApi(req, res, url, CODE_PATTERN.test(host[1]) ? host[1] : '', `${method} ${host[2]}`);
    if (path.startsWith('/organizer/')) return organizerApi(req, res, `${method} ${path.slice('/organizer'.length)}`);
    throw new HttpError(404, 'Not found');
  }

  /* ---------- One party, for its host ---------- */

  async function hostApi(req: IncomingMessage, res: ServerResponse, url: URL, code: string, route: string) {
    const party = code ? store.party(code) : undefined;
    // An unknown party answers like a wrong password.
    if (route === 'POST /login') return login(req, res, code, party?.passwordHash ?? noHash);
    if (route === 'POST /logout') return logout(req, res, code);
    const organizer = isLoggedIn(req, 'organizer');
    if (!party || !(organizer || isLoggedIn(req, code))) throw new HttpError(401, 'Log in first');

    if (route === 'GET /media') {
      if (url.searchParams.get('since') === String(store.revision)) return done(res);
      const items: HostItem[] = store.list(code).map(({ crc: _crc, ...item }) => item);
      return json(res, 200, { revision: store.revision, party: publicInfo(party), organizer, items });
    }
    if (route === 'GET /download') {
      const entries: ZipEntry[] = store.list(code).reverse().map((item) => ({
        name: mediaName(item), path: store.filePath(item), size: item.size, crc: item.crc, date: new Date(item.createdAt),
      }));
      // Two photos can only share a name if they share a second and the start of an id.
      const used = new Set<string>();
      for (const e of entries) { for (let n = 2, plain = e.name; used.has(e.name); n++) e.name = plain.replace(/(\.\w+)$/, `-${n}$1`); used.add(e.name); }
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': zipSize(entries), 'content-disposition': `attachment; filename="party-cam-${code}.zip"`, 'cache-control': 'no-store' });
      return pipeline(Readable.from(zip(entries)), res);
    }
    const one = /^(GET|HEAD|DELETE) \/media\/([0-9a-f]{32})(\/file|\/thumb)?$/.exec(route);
    const item = one && store.get(code, one[2]);
    if (!item) throw new HttpError(404, 'Not found');
    if (one[1] === 'DELETE' && !one[3]) { await store.remove(code, item.id); return done(res); }
    if (one[3] === '/thumb') return sendFile(req, res, store.thumbPath(item.id), (await stat(store.thumbPath(item.id))).size, { ...MEDIA_HEADERS, 'content-type': 'image/jpeg' });
    if (one[3] === '/file') {
      const headers: Record<string, string> = { ...MEDIA_HEADERS, 'content-type': item.type };
      if (url.searchParams.has('download')) headers['content-disposition'] = `attachment; filename="${mediaName(item)}"`;
      return sendFile(req, res, store.filePath(item), item.size, headers);
    }
    throw new HttpError(404, 'Not found');
  }

  /* ---------- All parties, for the organizer ---------- */

  async function organizerApi(req: IncomingMessage, res: ServerResponse, route: string) {
    if (route === 'POST /login') return login(req, res, 'organizer', organizerHash);
    if (route === 'POST /logout') return logout(req, res, 'organizer');
    if (!isLoggedIn(req, 'organizer')) throw new HttpError(401, 'Log in first');

    if (route === 'GET /parties') {
      const overview: Overview = { parties: store.parties(), activity: store.activity(), usedBytes: store.usedBytes(), maxBytes: maxStorageBytes, freeBytes: store.freeBytes() };
      return json(res, 200, overview);
    }
    if (route === 'POST /parties') {
      const given = await readJson(req), settings = checkSettings(given, maxStorageBytes), password = newPassword();
      const { code } = store.addParty(settings, await hashPassword(password), given.open === true);
      return json(res, 201, { code, password }); // the only time it's readable
    }
    const one = /^(\w+) \/parties\/([^/]+)(\/open|\/close|\/password)?$/.exec(route);
    const party = one && store.party(one[2]);
    if (!party) throw new HttpError(404, 'This party doesn’t exist anymore.');
    const action = `${one[1]} ${one[3] ?? ''}`.trim();
    if (action === 'PUT') { store.editParty(party.code, checkSettings(await readJson(req), maxStorageBytes)); return done(res); }
    if (action === 'POST /open' || action === 'POST /close') { store.setOpen(party, action === 'POST /open'); return done(res); }
    if (action === 'POST /password') {
      const password = newPassword();
      store.setPassword(party, await hashPassword(password));
      return json(res, 200, { password });
    }
    if (action === 'DELETE') {
      if ((await readJson(req)).name !== party.name) throw new HttpError(400, 'The name doesn’t match.');
      await store.removeParty(party);
      return done(res);
    }
    throw new HttpError(404, 'Not found');
  }

  async function page(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!distDir || (req.method !== 'GET' && req.method !== 'HEAD')) throw new HttpError(404, 'Not found');
    let path: string;
    try { path = normalize(decodeURIComponent(url.pathname)); } catch { throw new HttpError(400, 'Bad address'); }
    if (path.includes('\0')) throw new HttpError(400, 'Bad address');
    // /camera/party-code is the camera page; the page reads the code itself.
    path = pageFor(path);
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
