/* IndexedDB, one small database per browser. No server, no sync. */

const NAME = 'sout-w-soura';
const VERSION = 1;
export const STORES = ['meta', 'people', 'editions', 'songs', 'works', 'photos'];

let dbp = null;

export function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: name === 'meta' ? 'k' : 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try { out = fn(s); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(out && typeof out === 'object' && 'result' in out ? out.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const getAll = (store) => tx(store, 'readonly', (s) => s.getAll());
export const getOne = (store, id) => tx(store, 'readonly', (s) => s.get(id));
export const put = (store, rec) => tx(store, 'readwrite', (s) => s.put(rec));
export const del = (store, id) => tx(store, 'readwrite', (s) => s.delete(id));

export async function clearStore(store) {
  await tx(store, 'readwrite', (s) => s.clear());
}

export async function clearAll() {
  for (const name of STORES) await clearStore(name);
}

export function uid(prefix) {
  const id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
  return prefix ? `${prefix}-${id.slice(0, 8)}` : id;
}
