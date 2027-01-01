// Photos and videos live in IndexedDB on this device.

let connection;

function connect() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('party-cam', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos', { keyPath: 'id' });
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

async function run(mode, work, retry = true) {
  try {
    const db = await connect();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('photos', mode);
      const request = work(tx.objectStore('photos'));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? request?.error);
    });
  } catch (error) {
    // Safari can drop the connection while the page is in the background.
    if (retry && ['InvalidStateError', 'UnknownError'].includes(error?.name)) {
      connection = null;
      return run(mode, work, false);
    }
    throw error;
  }
}

export const listPhotos = async () => (await run('readonly', (s) => s.getAll())).sort((a, b) => b.createdAt - a.createdAt);
export const addPhoto = (photo) => run('readwrite', (s) => s.add(photo));
export const deletePhotos = (ids) => run('readwrite', (s) => { ids.forEach((id) => s.delete(id)); });
