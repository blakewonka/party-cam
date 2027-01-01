// This device's photos and videos, and sharing them with the host in the background.
import { addItem, deleteItems, forgetDeletion, listDeletions, listItems, updateItem, type Item } from '../engine/store.ts';
import { maxBytes, type MediaType, type UploadInfo } from '../shared/media.ts';
import type { PartyInfo } from '../shared/party.ts';
import { createState } from '../ui/state.ts';
import { getGuest } from './guest.ts';
import { standalone } from './standalone.ts';

/** Newest first, from every party this phone has been to. */
export const library = createState<readonly Item[]>([]);

/** What to show at one party. Photos from before parties existed are never hidden. */
export const itemsAt = (party: PartyInfo, items: readonly Item[]) => items.filter((item) => (item.party ? item.party === party.code : party.first || !item.upload));

/** The party that took over everything from before, once this phone has seen it. */
let first: string | undefined;

const change = (id: string, patch: Partial<Item>) => {
  library.set(library.get().map((item) => (item.id === id ? { ...item, ...patch } : item)));
  return updateItem(id, patch).catch(console.error);
};

export async function loadLibrary() {
  library.set(await listItems());
  share();
}

export function foundFirstParty(code: string) {
  first = code;
  share();
}

export async function add(item: Item) {
  if (standalone) {
    await addItem(item);
    library.set([item, ...library.get()]);
    return;
  }
  const tooLarge = item.blob.size > maxBytes(item.blob.type);
  const ready: Item = { ...item, upload: tooLarge ? 'refused' : 'waiting', ...(tooLarge && { reason: 'It’s too large to share.' }) };
  await addItem(ready);
  library.set([ready, ...library.get()]);
  share();
}

export async function remove(ids: ReadonlySet<string>) {
  const gone = library.get().filter((item) => ids.has(item.id));
  // A waiting one may have arrived without us hearing back, so the server is told about those too.
  await deleteItems([...ids], gone.filter((item) => item.upload === 'shared' || item.upload === 'waiting').map(({ id, party }) => ({ id, party })));
  library.set(library.get().filter((item) => !ids.has(item.id)));
  if (sending && ids.has(sending.id)) sending.abort.abort();
  share();
}

/* ---------- Talking to the server ---------- */

const ASK_FIRST_BYTES = 5e6; // from here on, hear whether it's welcome before sending it
const PAUSES = [2, 5, 15, 30, 60]; // seconds between tries while there's no connection
let sending: { id: string; abort: AbortController } | null = null;
let running = false, again = false, failures = 0;
let timer: ReturnType<typeof setTimeout>;

class Refused extends Error {}

async function call(method: string, party: string, id: string, body?: Blob, signal?: AbortSignal) {
  const res = await fetch(`/api/party/${party}/media/${id}`, { method, body, signal, headers: { authorization: `Bearer ${getGuest()!.key}` } });
  if (res.ok) return;
  const { error = res.statusText } = await res.json().catch(() => ({}));
  // These won't get better by trying again; anything else might.
  throw [400, 401, 403, 409, 410, 413, 415].includes(res.status) ? new Refused(error) : new Error(error);
}

async function send(item: Item, party: string) {
  const info: UploadInfo = {
    createdAt: item.createdAt, facing: item.facing, type: item.blob.type as MediaType, width: item.width, height: item.height,
    duration: item.duration ?? null, guest: getGuest()!.name, thumbSize: item.thumb.size, size: item.blob.size,
  };
  const details = new TextEncoder().encode(JSON.stringify(info));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, details.length);
  sending = { id: item.id, abort: new AbortController() };
  try {
    if (item.blob.size > ASK_FIRST_BYTES) await call('POST', party, item.id, new Blob([details]), sending.abort.signal);
    await call('PUT', party, item.id, new Blob([length, details, item.thumb, item.blob]), sending.abort.signal);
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
  if (standalone || !getGuest()) return;
  if (running) { again = true; return; }
  running = true;
  clearTimeout(timer);
  try {
    do {
      again = false;
      for (const { id, party = first } of await listDeletions()) {
        if (!party) continue;
        await call('DELETE', party, id).catch((error) => { if (!(error instanceof Refused)) throw error; });
        await forgetDeletion(id);
      }
      const next = library.get().findLast((item) => item.upload === 'waiting' && (item.party ?? first));
      if (next) { await send(next, (next.party ?? first)!); again = true; }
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
