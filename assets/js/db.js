/* IndexedDB, one small database per browser. No server, no sync. */

const NAME = 'sout-w-soura';
const VERSION = 2;
export const STORES = ['meta', 'people', 'editions', 'songs', 'works', 'photos', 'rooms'];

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
      // v2: paintings stopped belonging to an evening only. Existing records
      // get the new fields, and keep the edition they were recorded under.
      if (db.objectStoreNames.contains('works') && req.transaction) {
        const works = req.transaction.objectStore('works');
        const cursorReq = works.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          const w = cursor.value;
          if (!Array.isArray(w.roomIds) || !('editionId' in w)) {
            cursor.update({ ...w, editionId: w.editionId || '', roomIds: Array.isArray(w.roomIds) ? w.roomIds : [] });
          }
          cursor.continue();
        };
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
const putRaw = (store, rec) => tx(store, 'readwrite', (s) => s.put(rec));

/* Anything written to a content store is a local draft until it is exported
   and committed, so the loader knows not to throw it away silently. */
export async function put(store, rec) {
  const out = await putRaw(store, rec);
  if (store !== 'meta') await putRaw('meta', { k: 'dirty', v: 1 });
  return out;
}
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
