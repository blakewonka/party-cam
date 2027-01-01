// Parties, and their photos and videos on disk with a SQLite list of them.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, rmSync, statfsSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { EXTENSIONS, type HostItem, type MediaType, type UploadInfo } from '../src/shared/media.ts';
import type { Activity, EventKind, PartyOverview, PartySettings, PartyState } from '../src/shared/party.ts';
import { newCode } from './secrets.ts';

export interface StoredItem extends HostItem { crc: number }
export interface Party extends PartySettings {
  code: string; passwordHash: string; first: boolean; createdAt: number; state: PartyState; closedAt: number | null;
}
type PartyRow = Omit<Party, 'state' | 'allowVideo' | 'first'> & { status: PartyState; allowVideo: number; first: number };
type MediaRow = { id: string; party: string; owner: string; deleted: number };

const ITEM = 'id, guest, createdAt, type, width, height, duration, size, crc';
/** Uploads by one guest this close together are one line of activity. */
const BURST_MS = 10 * 60e3;

function toParty({ status, allowVideo, first, ...row }: PartyRow): Party {
  const ended = status === 'open' && row.endsAt !== null && row.endsAt <= Date.now();
  return { ...row, allowVideo: !!allowVideo, first: !!first, state: ended ? 'closed' : status, closedAt: ended ? row.endsAt : row.closedAt };
}

export class Store {
  #db: DatabaseSync;
  #media: string;
  #incoming: string;
  /** Changes whenever a list does, so a dashboard can ask "anything new?". */
  revision = Date.now();

  /** `firstPasswordHash` protects the party that takes over photos from before there were several. */
  constructor(dataDir: string, firstPasswordHash: string | null = null) {
    this.#media = join(dataDir, 'media');
    this.#incoming = join(dataDir, 'incoming');
    mkdirSync(this.#media, { recursive: true });
    mkdirSync(this.#incoming, { recursive: true });
    for (const name of readdirSync(this.#incoming)) rmSync(join(this.#incoming, name)); // cut-off uploads
    const path = join(dataDir, 'party.db'), existed = existsSync(path);
    this.#db = new DatabaseSync(path);
    this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON');
    const { user_version: version } = this.#db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version < 1) this.#createParties(existed ? join(dataDir, `before-parties-${Date.now()}.db`) : null, firstPasswordHash);
  }

  /** Everything from before belongs to a first party. All of it happens, or nothing. */
  #createParties(backup: string | null, passwordHash: string | null) {
    const old = this.#db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'media'").get();
    if (old && backup) this.#db.prepare('VACUUM INTO ?').run(backup);
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      if (old) this.#db.exec('ALTER TABLE media RENAME TO old_media; DROP TABLE IF EXISTS sessions');
      this.#db.exec(`
        CREATE TABLE parties (
          code TEXT PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL, welcome TEXT NOT NULL, status TEXT NOT NULL, allowVideo INTEGER NOT NULL,
          maxBytes INTEGER NOT NULL, endsAt INTEGER, closedAt INTEGER, passwordHash TEXT NOT NULL, first INTEGER NOT NULL DEFAULT 0, createdAt INTEGER NOT NULL
        );
        CREATE TABLE media (
          id TEXT PRIMARY KEY, party TEXT NOT NULL REFERENCES parties(code) ON DELETE CASCADE, owner TEXT NOT NULL, guest TEXT NOT NULL DEFAULT '',
          createdAt INTEGER NOT NULL DEFAULT 0, receivedAt INTEGER NOT NULL DEFAULT 0, facing TEXT, type TEXT NOT NULL DEFAULT 'image/jpeg',
          width INTEGER NOT NULL DEFAULT 0, height INTEGER NOT NULL DEFAULT 0, duration INTEGER, size INTEGER NOT NULL DEFAULT 0,
          crc INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX media_party ON media (party, deleted, createdAt);
        CREATE TABLE sessions (hash TEXT PRIMARY KEY, scope TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE events (at INTEGER NOT NULL, code TEXT NOT NULL, party TEXT NOT NULL, kind TEXT NOT NULL);
      `);
      if (old && passwordHash) {
        const used = (this.#db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM old_media WHERE deleted = 0').get() as { n: number }).n;
        const { code } = this.addParty({ name: 'My party', date: '', welcome: '', allowVideo: true, maxBytes: Math.max(5e9, used * 2), endsAt: null }, passwordHash, true, true);
        this.#db.prepare(`INSERT INTO media SELECT id, ?, owner, guest, createdAt, receivedAt, facing, type, width, height, duration, size, crc, deleted FROM old_media`).run(code);
      } else if (old && this.#db.prepare('SELECT 1 FROM old_media').get()) {
        throw new Error('There are photos from before parties, but no host password to protect them with');
      }
      if (old) this.#db.exec('DROP TABLE old_media');
      this.#db.exec('PRAGMA user_version = 1; COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      this.#db.close();
      throw error;
    }
  }

  close() { this.#db.close(); }

  /* ---------- Parties ---------- */

  addParty(settings: PartySettings, passwordHash: string, open: boolean, first = false) {
    const code = newCode(), now = Date.now();
    this.#db.prepare(`INSERT INTO parties (code, name, date, welcome, status, allowVideo, maxBytes, endsAt, closedAt, passwordHash, first, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`).run(code, settings.name, settings.date, settings.welcome, open ? 'open' : 'upcoming',
      Number(settings.allowVideo), settings.maxBytes, settings.endsAt, passwordHash, Number(first), now);
    this.#log(code, settings.name, 'created');
    return this.party(code)!;
  }

  party(code: string) {
    const row = this.#db.prepare('SELECT * FROM parties WHERE code = ?').get(code) as PartyRow | undefined;
    return row && toParty(row);
  }

  editParty(code: string, s: PartySettings) {
    this.#db.prepare('UPDATE parties SET name = ?, date = ?, welcome = ?, allowVideo = ?, maxBytes = ?, endsAt = ? WHERE code = ?')
      .run(s.name, s.date, s.welcome, Number(s.allowVideo), s.maxBytes, s.endsAt, code);
    this.#log(code, s.name, 'edited');
  }

  /** Opening again after the end time removes that time, or it would close at once. */
  setOpen(party: Party, open: boolean) {
    const now = Date.now(), endsAt = open && party.endsAt !== null && party.endsAt <= now ? null : party.endsAt;
    this.#db.prepare('UPDATE parties SET status = ?, closedAt = ?, endsAt = ? WHERE code = ?').run(open ? 'open' : 'closed', open ? null : now, endsAt, party.code);
    this.#log(party.code, party.name, open ? 'opened' : 'closed');
  }

  /** Also logs out everyone who used the old password. */
  setPassword(party: Party, passwordHash: string) {
    this.#db.prepare('UPDATE parties SET passwordHash = ? WHERE code = ?').run(passwordHash, party.code);
    this.#db.prepare('DELETE FROM sessions WHERE scope = ?').run(party.code);
    this.#log(party.code, party.name, 'password');
  }

  async removeParty({ code, name }: Party) {
    const ids = this.#db.prepare('SELECT id FROM media WHERE party = ?').all(code) as { id: string }[];
    this.#db.prepare('DELETE FROM sessions WHERE scope = ?').run(code);
    this.#db.prepare('DELETE FROM parties WHERE code = ?').run(code);
    this.#log(code, name, 'deleted');
    for (const { id } of ids) await this.#removeFiles(id);
  }

  parties(): PartyOverview[] {
    const rows = this.#db.prepare(`
      SELECT p.*, COUNT(m.id) AS items, COALESCE(SUM(m.type LIKE 'video/%'), 0) AS videos, COUNT(DISTINCT m.owner) AS guests,
        COALESCE(SUM(m.size), 0) AS bytes, MAX(m.receivedAt) AS lastAt
      FROM parties p LEFT JOIN media m ON m.party = p.code AND m.deleted = 0 GROUP BY p.code ORDER BY p.createdAt DESC`).all() as unknown as (PartyRow & { items: number; videos: number; guests: number; bytes: number; lastAt: number | null })[];
    return rows.map(({ items, videos, guests, bytes, lastAt, ...row }) => {
      const { passwordHash: _secret, ...party } = toParty(row);
      return { ...party, photos: items - videos, videos, guests, bytes, lastAt };
    });
  }

  /** What happened lately, newest first. */
  activity(limit = 40): Activity[] {
    const shared = this.#db.prepare(`
      SELECT MAX(m.receivedAt) AS at, p.code, p.name AS party, m.guest, SUM(m.type NOT LIKE 'video/%') AS photos, SUM(m.type LIKE 'video/%') AS videos
      FROM media m JOIN parties p ON p.code = m.party WHERE m.deleted = 0
      GROUP BY m.party, m.owner, m.guest, m.receivedAt / ${BURST_MS} ORDER BY at DESC LIMIT ?`).all(limit) as unknown as Omit<Extract<Activity, { kind: 'shared' }>, 'kind'>[];
    const events = this.#db.prepare('SELECT at, code, party, kind FROM events ORDER BY at DESC, rowid DESC LIMIT ?').all(limit) as unknown as Activity[];
    return [...shared.map((s) => ({ ...s, kind: 'shared' as const })), ...events].sort((a, b) => b.at - a.at).slice(0, limit);
  }

  #log(code: string, party: string, kind: EventKind) {
    this.#db.prepare('INSERT INTO events (at, code, party, kind) VALUES (?, ?, ?, ?)').run(Date.now(), code, party, kind);
    this.revision++;
  }

  /* ---------- Photos and videos ---------- */

  incomingPath(name: string) { return join(this.#incoming, name); }
  filePath({ id, type }: { id: string; type: MediaType }) { return join(this.#media, `${id}.${EXTENSIONS[type]}`); }
  thumbPath(id: string) { return join(this.#media, `${id}.thumb.jpg`); }

  find(id: string) { return this.#db.prepare('SELECT id, party, owner, deleted FROM media WHERE id = ?').get(id) as MediaRow | undefined; }
  get(party: string, id: string) {
    return this.#db.prepare(`SELECT ${ITEM} FROM media WHERE id = ? AND party = ? AND deleted = 0`).get(id, party) as StoredItem | undefined;
  }
  list(party: string) {
    return this.#db.prepare(`SELECT ${ITEM} FROM media WHERE party = ? AND deleted = 0 ORDER BY createdAt DESC, id`).all(party) as unknown as StoredItem[];
  }

  /** In one party, or in all of them. */
  usedBytes(party: string | null = null) {
    return (this.#db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM media WHERE deleted = 0 AND (? IS NULL OR party = ?)').get(party, party) as { n: number }).n;
  }
  freeBytes() { const { bavail, bsize } = statfsSync(this.#media); return bavail * bsize; }

  /** Files an upload that has completely arrived, unless it or its party was deleted on the way. */
  async add(party: string, id: string, owner: string, info: UploadInfo, crc: number, file: string, thumb: string) {
    await rename(file, this.filePath({ id, type: info.type }));
    await rename(thumb, this.thumbPath(id));
    const { changes } = this.#db.prepare(`INSERT OR IGNORE INTO media (id, party, owner, guest, createdAt, receivedAt, facing, type, width, height, duration, size, crc)
      SELECT ?, code, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM parties WHERE code = ?`)
      .run(id, owner, info.guest, info.createdAt, Date.now(), info.facing, info.type, info.width, info.height, info.duration, info.size, crc, party);
    if (changes) { this.revision++; return; }
    const known = this.find(id);
    if (!known || known.deleted) await this.#removeFiles(id);
  }

  /** Remembers the id, so an upload still on its way can't bring it back. */
  async remove(party: string, id: string, owner = '') {
    this.#db.prepare("INSERT INTO media (id, party, owner, deleted) VALUES (?, ?, ?, 1) ON CONFLICT(id) DO UPDATE SET deleted = 1, guest = ''").run(id, party, owner);
    this.revision++;
    await this.#removeFiles(id);
  }

  async #removeFiles(id: string) {
    const names = [...Object.keys(EXTENSIONS).map((type) => this.filePath({ id, type: type as MediaType })), this.thumbPath(id)];
    await Promise.all(names.map((name) => rm(name, { force: true })));
  }

  /* ---------- Logins: scope is a party's code, or 'organizer' ---------- */

  addSession(hash: string, scope: string, expires: number) {
    this.#db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
    this.#db.prepare('INSERT INTO sessions (hash, scope, expires) VALUES (?, ?, ?)').run(hash, scope, expires);
  }
  hasSession(hash: string, scope: string) { return !!this.#db.prepare('SELECT 1 FROM sessions WHERE hash = ? AND scope = ? AND expires > ?').get(hash, scope, Date.now()); }
  removeSession(hash: string) { this.#db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash); }
}
