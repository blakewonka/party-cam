// This device's photos and videos, and sharing them with the host in the background.
import { addItem, deleteItems, forgetDeletion, listDeletions, listItems, updateItem, type Item } from '../engine/store.ts';
import { maxBytes, type MediaType, type UploadInfo } from '../shared/media.ts';
import { createState } from '../ui/state.ts';
import { getGuest } from './guest.ts';

/** Newest first. */
export const library = createState<readonly Item[]>([]);

const change = (id: string, patch: Partial<Item>) => {
  library.set(library.get().map((item) => (item.id === id ? { ...item, ...patch } : item)));
  return updateItem(id, patch).catch(console.error);
};

export async function loadLibrary() {
  library.set(await listItems());
  share();
}

export async function add(item: Item) {
  const tooLarge = item.blob.size > maxBytes(item.blob.type);
  const ready: Item = { ...item, upload: tooLarge ? 'refused' : 'waiting', ...(tooLarge && { reason: 'It’s too large to share.' }) };
  await addItem(ready);
  library.set([ready, ...library.get()]);
  share();
}

export async function remove(ids: ReadonlySet<string>) {
  const gone = library.get().filter((item) => ids.has(item.id));
  // A waiting one may have arrived without us hearing back, so the server is told about those too.
  await deleteItems([...ids], gone.filter((item) => item.upload === 'shared' || item.upload === 'waiting').map((item) => item.id));
  library.set(library.get().filter((item) => !ids.has(item.id)));
  if (sending && ids.has(sending.id)) sending.abort.abort();
  share();
}

/* ---------- Talking to the server ---------- */

const PAUSES = [2, 5, 15, 30, 60]; // seconds between tries while there's no connection
let sending: { id: string; abort: AbortController } | null = null;
let running = false, again = false, failures = 0;
let timer: ReturnType<typeof setTimeout>;

class Refused extends Error {}

async function call(method: string, id: string, body?: Blob, signal?: AbortSignal) {
  const res = await fetch(`/api/media/${id}`, { method, body, signal, headers: { authorization: `Bearer ${getGuest()!.key}` } });
  if (res.ok) return;
  const { error = res.statusText } = await res.json().catch(() => ({}));
  // These won't get better by trying again; anything else might.
  throw [400, 401, 403, 409, 413, 415].includes(res.status) ? new Refused(error) : new Error(error);
}

async function send(item: Item) {
  const info: UploadInfo = {
    createdAt: item.createdAt, facing: item.facing, type: item.blob.type as MediaType, width: item.width, height: item.height,
    duration: item.duration ?? null, guest: getGuest()!.name, thumbSize: item.thumb.size, size: item.blob.size,
  };
  const details = new TextEncoder().encode(JSON.stringify(info));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, details.length);
  sending = { id: item.id, abort: new AbortController() };
  try {
    await call('PUT', item.id, new Blob([length, details, item.thumb, item.blob]), sending.abort.signal);
    await change(item.id, { upload: 'shared' });
  } catch (error) {
    if (sending.abort.signal.aborted) return; // deleted meanwhile
    if (!(error instanceof Refused)) throw error;
    await change(item.id, { upload: 'refused', reason: error.message });
  } finally {
    sending = null;
  }
}

/** Sends everything that's waiting, one at a time, and keeps trying until it's done. */
async function share() {
  if (!getGuest()) return;
  if (running) { again = true; return; }
  running = true;
  clearTimeout(timer);
  try {
    do {
      again = false;
      for (const id of await listDeletions()) {
        await call('DELETE', id).catch((error) => { if (!(error instanceof Refused)) throw error; });
        await forgetDeletion(id);
      }
      const next = library.get().findLast((item) => item.upload === 'waiting');
      if (next) { await send(next); again = true; }
      failures = 0;
    } while (again);
  } catch {
    timer = setTimeout(share, PAUSES[Math.min(failures++, PAUSES.length - 1)] * 1000);
  } finally {
    running = false;
  }
}
addEventListener('online', share);
document.addEventListener('visibilitychange', () => { if (!document.hidden) share(); });
