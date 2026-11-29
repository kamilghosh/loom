// Tiny IndexedDB wrapper. Everything lives on this device.
const DB_NAME = 'loom';
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('notes', { keyPath: 'id' });
      db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
    t.onerror = () => reject(t.error);
  });
}

export const db = {
  allNotes: () => tx('notes', 'readonly', s => s.getAll()),
  putNote: note => tx('notes', 'readwrite', s => s.put(note)),
  putNotes: notes => tx('notes', 'readwrite', s => notes.forEach(n => s.put(n))),
  deleteNote: id => tx('notes', 'readwrite', s => s.delete(id)),
  clearNotes: () => tx('notes', 'readwrite', s => s.clear()),
  get: key => tx('kv', 'readonly', s => s.get(key)),
  set: (key, val) => tx('kv', 'readwrite', s => s.put(val, key)),
};

// Ask Safari not to evict this data under storage pressure.
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
