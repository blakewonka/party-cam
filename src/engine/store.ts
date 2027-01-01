// Photos and videos live in IndexedDB on this device, with what still has to be told to the server.
import type { Facing } from '../shared/media.ts';

export interface Item {
  id: string; createdAt: number; facing: Facing; width: number; height: number; duration?: number; blob: Blob; thumb: Blob;
  /** The party's code. Missing for photos from before there were several. */
  party?: string;
  /** Missing for photos taken before sharing existed: those stay private. */
  upload?: 'waiting' | 'shared' | 'refused';
  reason?: string;
}

let connection: Promise<IDBDatabase> | null = null;

function connect() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('party-cam', 2);
    request.onupgradeneeded = () => {
      const { result: db } = request;
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('deletions')) db.createObjectStore('deletions', { keyPath: 'id' });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => { connection = null; };
      db.onversionchange = () => { db.close(); connection = null; };
      resolve(db);
    };
  }).catch((error) => { connection = null; throw error; });
  return connection;
}

type Name = 'photos' | 'deletions';
async function run<T>(names: Name[], mode: IDBTransactionMode, work: (...stores: IDBObjectStore[]) => IDBRequest<T> | void, retry = true): Promise<T | undefined> {
  try {
    const db = await connect();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(names, mode);
      const request = work(...names.map((name) => tx.objectStore(name)));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? request?.error);
    });
  } catch (error) {
    // Safari can drop the connection while the page is in the background.
    if (retry && ['InvalidStateError', 'UnknownError'].includes((error as DOMException)?.name)) {
      connection = null;
      return run(names, mode, work, false);
    }
    throw error;
  }
}

export const listItems = async () => (await run<Item[]>(['photos'], 'readonly', (s) => s.getAll()) ?? []).sort((a, b) => b.createdAt - a.createdAt);
export const addItem = (item: Item) => run(['photos'], 'readwrite', (s) => s.add(item));

/** Changes an item, unless it was deleted in the meantime. */
export const updateItem = (id: string, change: Partial<Item>) => run(['photos'], 'readwrite', (s) => {
  const request = s.get(id);
  request.onsuccess = () => { if (request.result) s.put({ ...request.result, ...change }); };
});

export interface Deletion { id: string; party?: string }
/** Deletes items here; the `shared` ones are also remembered until the server has deleted them. */
export const deleteItems = (ids: string[], shared: Deletion[]) => run(['photos', 'deletions'], 'readwrite', (photos, deletions) => {
  ids.forEach((id) => photos.delete(id));
  shared.forEach((deletion) => deletions.put(deletion));
});
export const listDeletions = async () => await run<Deletion[]>(['deletions'], 'readonly', (s) => s.getAll()) ?? [];
export const forgetDeletion = (id: string) => run(['deletions'], 'readwrite', (s) => { s.delete(id); });
