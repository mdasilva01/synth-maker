// Kept sounds: patches saved inside the browser with one click (the Keep
// button), listed in the File menu to load again. Stored in IndexedDB, so
// they survive reloads. Per browser and device: Save patch makes a file to
// move them.
//
// Each record: { id, name, savedAt (ms), json (the patch file's JSON) }.

const dbName = "foliage";
const storeName = "keptSounds";

let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("This browser can't keep sounds."));
        return;
      }
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    // A failed open (private window, storage blocked) can be retried later.
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

// Runs `work(store)` in one transaction and resolves with its request's
// result once the transaction has finished.
async function withStore(mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = work(transaction.objectStore(storeName));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

// Every kept sound, newest first, for the list.
export async function listKeptSounds() {
  const all = (await withStore("readonly", (store) => store.getAll())) ?? [];
  return all
    .map(({ id, name, savedAt }) => ({ id, name, savedAt }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

export async function keepSound({ name, json }) {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await withStore("readwrite", (store) => store.put({ id, name, savedAt: Date.now(), json }));
  return id;
}

export function getKeptSound(id) {
  return withStore("readonly", (store) => store.get(id));
}

export function deleteKeptSound(id) {
  return withStore("readwrite", (store) => store.delete(id));
}
