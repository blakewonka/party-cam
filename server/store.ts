// Photos and videos on disk, with a SQLite list of them.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync, statfsSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { EXTENSIONS, type HostItem, type MediaType, type UploadInfo } from '../src/shared/media.ts';

export interface StoredItem extends HostItem { crc: number }
type Row = { id: string; owner: string; deleted: number };

export class Store {
  #db: DatabaseSync;
  #media: string;
  #incoming: string;
  /** Changes whenever the list does, so the dashboard can ask "anything new?". */
  revision = Date.now();

  constructor(dataDir: string) {
    this.#media = join(dataDir, 'media');
    this.#incoming = join(dataDir, 'incoming');
    mkdirSync(this.#media, { recursive: true });
    mkdirSync(this.#incoming, { recursive: true });
    for (const name of readdirSync(this.#incoming)) rmSync(join(this.#incoming, name)); // cut-off uploads
    this.#db = new DatabaseSync(join(dataDir, 'party.db'));
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS media (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, guest TEXT NOT NULL DEFAULT '', createdAt INTEGER NOT NULL DEFAULT 0,
        receivedAt INTEGER NOT NULL DEFAULT 0, facing TEXT, type TEXT NOT NULL DEFAULT 'image/jpeg', width INTEGER NOT NULL DEFAULT 0,
        height INTEGER NOT NULL DEFAULT 0, duration INTEGER, size INTEGER NOT NULL DEFAULT 0, crc INTEGER NOT NULL DEFAULT 0,
        deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    `);
  }

  close() { this.#db.close(); }

  incomingPath(name: string) { return join(this.#incoming, name); }
  filePath({ id, type }: { id: string; type: MediaType }) { return join(this.#media, `${id}.${EXTENSIONS[type]}`); }
  thumbPath(id: string) { return join(this.#media, `${id}.thumb.jpg`); }

  find(id: string) { return this.#db.prepare('SELECT id, owner, deleted FROM media WHERE id = ?').get(id) as Row | undefined; }

  get(id: string) {
    return this.#db.prepare('SELECT id, guest, createdAt, type, width, height, duration, size, crc FROM media WHERE id = ? AND deleted = 0').get(id) as StoredItem | undefined;
  }

  list() {
    return this.#db.prepare('SELECT id, guest, createdAt, type, width, height, duration, size, crc FROM media WHERE deleted = 0 ORDER BY createdAt DESC, id').all() as unknown as StoredItem[];
  }

  usedBytes() { return (this.#db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM media WHERE deleted = 0').get() as { n: number }).n; }
  freeBytes() { const { bavail, bsize } = statfsSync(this.#media); return bavail * bsize; }

  /** Files an upload that has completely arrived. Does nothing if its id is already taken. */
  async add(id: string, owner: string, info: UploadInfo, crc: number, file: string, thumb: string) {
    await rename(file, this.filePath({ id, type: info.type }));
    await rename(thumb, this.thumbPath(id));
    const { changes } = this.#db.prepare(`INSERT OR IGNORE INTO media (id, owner, guest, createdAt, receivedAt, facing, type, width, height, duration, size, crc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, owner, info.guest, info.createdAt, Date.now(), info.facing, info.type, info.width, info.height, info.duration, info.size, crc);
    if (changes) this.revision++;
    else if (this.find(id)?.deleted) await this.#removeFiles(id);
  }

  /** Remembers the id, so an upload still on its way can't bring it back. */
  async remove(id: string, owner = '') {
    this.#db.prepare('INSERT INTO media (id, owner, deleted) VALUES (?, ?, 1) ON CONFLICT(id) DO UPDATE SET deleted = 1, guest = \'\'').run(id, owner);
    this.revision++;
    await this.#removeFiles(id);
  }

  async #removeFiles(id: string) {
    const names = [...Object.keys(EXTENSIONS).map((type) => this.filePath({ id, type: type as MediaType })), this.thumbPath(id)];
    await Promise.all(names.map((name) => rm(name, { force: true })));
  }

  addSession(hash: string, expires: number) {
    this.#db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
    this.#db.prepare('INSERT INTO sessions (hash, expires) VALUES (?, ?)').run(hash, expires);
  }
  hasSession(hash: string) { return !!this.#db.prepare('SELECT 1 FROM sessions WHERE hash = ? AND expires > ?').get(hash, Date.now()); }
  removeSession(hash: string) { this.#db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash); }
}
