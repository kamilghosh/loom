// Storage with two homes:
//  - inside Claude (claude.ai page): the viewer's private space in their Claude account
//    (data/users/<id>/...), so notes follow them across devices;
//  - standalone (GitHub Pages): IndexedDB on this device.
// The rest of the app only sees the `db` object below.

const DB_NAME = 'loom';
let backend = null;      // 'cloud' | 'local'
let cloud = null;        // { db, uid }
const lastSaved = new Map(); // id -> JSON written, to skip writes that change nothing

// ---------- local (IndexedDB) ----------
let idbp;
function idb() {
  if (idbp) return idbp;
  idbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('notes', { keyPath: 'id' });
      req.result.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return idbp;
}
async function tx(store, mode, fn) {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
    t.onerror = () => reject(t.error);
  });
}

// ---------- cloud (Claude account) ----------
// Strokes are packed into a compact string to stay well under the 256 KiB document limit.
function pack(note) {
  const { strokes, ...rest } = note;
  const s = strokes.map(st => st.w + '|' + st.pts.map(p => p.map(v => Math.round(v * 10) / 10).join(',')).join(' ')).join('\n');
  return { ...rest, ink: s };
}
function unpack(doc) {
  const { ink, ...rest } = doc;
  const strokes = (ink || '').split('\n').filter(Boolean).map(line => {
    const [w, pts] = line.split('|');
    return { w: +w, pts: (pts || '').split(' ').filter(Boolean).map(p => p.split(',').map(Number)) };
  });
  return { ...rest, strokes };
}
const noteRef = id => cloud.db.collection('data/users/' + cloud.uid).doc('n_' + id);

// ---------- pick a home ----------
export async function initStorage() {
  if (window.claude?.use) {
    try {
      const [cdb, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      const uid = cdb && user ? await user.id() : null;
      if (cdb && uid) { cloud = { db: cdb, uid }; backend = 'cloud'; return backend; }
    } catch (e) { console.warn('Account storage unavailable', e); }
  }
  backend = 'local';
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  return backend;
}

const clean = ({ vx, vy, ...n }) => n;
function changed(n) {
  const j = JSON.stringify(n);
  if (lastSaved.get(n.id) === j) return false;
  lastSaved.set(n.id, j);
  return true;
}

export const db = {
  get backend() { return backend; },

  async allNotes() {
    let list;
    if (backend === 'cloud') {
      const snap = await cloud.db.collection('data/users/' + cloud.uid).get();
      list = snap.docs.filter(d => d.id.startsWith('n_')).map(d => unpack(d.data()));
    } else {
      list = await tx('notes', 'readonly', s => s.getAll());
    }
    list.forEach(n => lastSaved.set(n.id, JSON.stringify(n)));
    return list;
  },

  async putNote(note) {
    const n = clean(note);
    if (!changed(n)) return;
    if (backend === 'cloud') await noteRef(n.id).set(pack(n));
    else await tx('notes', 'readwrite', s => s.put(n));
  },

  async putNotes(notes) {
    const todo = notes.map(clean).filter(changed);
    if (!todo.length) return;
    if (backend === 'cloud') { for (const n of todo) await noteRef(n.id).set(pack(n)); }
    else await tx('notes', 'readwrite', s => todo.forEach(n => s.put(n)));
  },

  async deleteNote(id) {
    lastSaved.delete(id);
    if (backend === 'cloud') await noteRef(id).delete();
    else await tx('notes', 'readwrite', s => s.delete(id));
  },

  async get(key) {
    if (backend === 'cloud') {
      const d = await cloud.db.collection('data/users/' + cloud.uid).doc('kv_' + key).get();
      return d.exists ? d.data().value : undefined;
    }
    return tx('kv', 'readonly', s => s.get(key));
  },

  async set(key, val) {
    if (backend === 'cloud') return cloud.db.collection('data/users/' + cloud.uid).doc('kv_' + key).set({ value: val });
    return tx('kv', 'readwrite', s => s.put(val, key));
  },
};
