// Small helpers for plain Node requests and responses.
import { createReadStream } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Allows `limit` events per key in each window. */
export function limiter(limit: number, windowMs: number) {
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
export class Body {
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

/** A small JSON object from the request. */
export async function readJson(req: IncomingMessage, max = 10_000): Promise<Record<string, unknown>> {
  const size = Number(req.headers['content-length'] ?? NaN);
  if (!(size <= max)) throw new HttpError(413, 'Too long');
  let value: unknown;
  try { value = JSON.parse((await new Body(req).take(size)).toString()); } catch { /* refused below */ }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Unreadable request');
  return value as Record<string, unknown>;
}

export const json = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value));
};
export const done = (res: ServerResponse) => { res.writeHead(204, { 'cache-control': 'no-store' }).end(); };

export async function sendFile(req: IncomingMessage, res: ServerResponse, path: string, size: number, headers: Record<string, string>) {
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
