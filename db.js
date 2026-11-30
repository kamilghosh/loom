// Storage with two homes:
//  - inside Claude (claude.ai page): the viewer's private space in their Claude account
//    (data/users/<id>/...), so notes follow them across devices;
//  - standalone (GitHub Pages): IndexedDB on this device.
// The rest of the app only sees the `db` object below.

const DB_NAME = 'loom';
let backend = null;      // 'cloud' | 'local'
let cloud = null;        // { db, uid }
const lastSaved = new Map(); // id -> JSON written, to skip writes that change nothing
// Tags every write from this open page, so live updates can skip our own echoes.
const DEVICE = Math.random().toString(36).slice(2, 10);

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
// Each saved document in the account is capped at 256 KiB, and a full handwritten
// page can hold 40,000+ points. Ink is stored as small integer steps between points
// (half-pixel precision, 32 pressure levels) in a binary varint stream, base64'd.
// Anything still large is split across extra chunk documents.
const CHUNK = 180000;

function encodeInk(strokes) { // v3: also stores each stroke's pen color
  const out = [];
  const put = v => { v = v < 0 ? -v * 2 - 1 : v * 2; while (v >= 128) { out.push((v & 127) | 128); v = Math.floor(v / 128); } out.push(v); };
  put(strokes.length);
  for (const st of strokes) {
    put(Math.round(st.w * 10)); put(st.c || 0); put(st.pts.length);
    let px = 0, py = 0, pp = 0;
    for (const [x, y, p] of st.pts) {
      const qx = Math.round(x * 2), qy = Math.round(y * 2), qp = Math.round((p || 0) * 31);
      put(qx - px); put(qy - py); put(qp - pp); px = qx; py = qy; pp = qp;
    }
  }
  let bin = '';
  for (let i = 0; i < out.length; i += 8192) bin += String.fromCharCode.apply(null, out.slice(i, i + 8192));
  return btoa(bin);
}

function decodeInk(b64, v3 = true) {
  const bin = atob(b64); let i = 0;
  const get = () => { let v = 0, m = 1, b; do { b = bin.charCodeAt(i++); v += (b & 127) * m; m *= 128; } while (b & 128); return v % 2 ? -(v + 1) / 2 : v / 2; };
  const strokes = [];
  for (let s = get(), k = 0; k < s; k++) {
    const w = get() / 10, c = v3 ? get() : 0, n = get(), pts = [];
    let px = 0, py = 0, pp = 0;
    for (let j = 0; j < n; j++) { px += get(); py += get(); pp += get(); pts.push([px / 2, py / 2, pp / 31]); }
    strokes.push(c ? { w, c, pts } : { w, pts });
  }
  return strokes;
}

// note -> { doc, chunks: [string] }
function pack(note) {
  const { strokes, ...rest } = note;
  const ink = strokes?.length ? encodeInk(strokes) : '';
  if (ink.length <= CHUNK) return { doc: { ...rest, ink3: ink }, chunks: [] };
  const chunks = [];
  for (let i = 0; i < ink.length; i += CHUNK) chunks.push(ink.slice(i, i + CHUNK));
  return { doc: { ...rest, inkChunks: chunks.length, inkV: 3 }, chunks };
}

function unpackOld(ink) {
  return (ink || '').split('\n').filter(Boolean).map(line => {
    const [w, pts] = line.split('|');
    return { w: +w, pts: (pts || '').split(' ').filter(Boolean).map(p => p.split(',').map(Number)) };
  });
}

// doc (+ chunk strings) -> note
function unpack(doc, chunks = []) {
  const { ink, ink2, ink3, inkChunks, inkV, by, ...rest } = doc;
  let strokes = [];
  if (inkChunks) strokes = decodeInk(chunks.join(''), inkV === 3);
  else if (ink3) strokes = decodeInk(ink3, true);
  else if (ink2) strokes = decodeInk(ink2, false);
  else if (ink) strokes = unpackOld(ink);
  return { ...rest, strokes };
}

const userColl = () => cloud.db.collection('data/users/' + cloud.uid);
const noteRef = id => userColl().doc('n_' + id);
const chunkRef = (id, k) => userColl().doc(`c_${id}_${k}`);

async function cloudWrite(n) {
  const { doc, chunks } = pack(n);
  for (let k = 0; k < chunks.length; k++) await chunkRef(n.id, k).set({ d: chunks[k] });
  await noteRef(n.id).set({ ...doc, by: DEVICE }); // note last, so its chunks already exist
}

async function readChunks(id, count) {
  const parts = [];
  for (let k = 0; k < count; k++) { const d = await chunkRef(id, k).get(); parts.push(d.exists ? d.data().d : ''); }
  return parts;
}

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
const unchanged = n => lastSaved.get(n.id) === JSON.stringify(n);
const remember = n => lastSaved.set(n.id, JSON.stringify(n));

export const db = {
  get backend() { return backend; },

  async allNotes() {
    let list;
    if (backend === 'cloud') {
      const snap = await userColl().get();
      const chunkMap = new Map(snap.docs.filter(d => d.id.startsWith('c_')).map(d => [d.id, d.data().d]));
      list = snap.docs.filter(d => d.id.startsWith('n_')).map(d => {
        const data = d.data(), id = d.id.slice(2), parts = [];
        for (let k = 0; k < (data.inkChunks || 0); k++) parts.push(chunkMap.get(`c_${id}_${k}`) || '');
        return unpack(data, parts);
      });
    } else {
      list = await tx('notes', 'readonly', s => s.getAll());
    }
    list.forEach(n => lastSaved.set(n.id, JSON.stringify(n)));
    return list;
  },

  async putNote(note) {
    const n = clean(note);
    if (unchanged(n)) return;
    if (backend === 'cloud') await cloudWrite(n);
    else await tx('notes', 'readwrite', s => s.put(n));
    remember(n); // only after the save succeeded, so a failed save is retried next time
  },

  async putNotes(notes) {
    const todo = notes.map(clean).filter(n => !unchanged(n));
    if (!todo.length) return;
    if (backend === 'cloud') { for (const n of todo) { await cloudWrite(n); remember(n); } }
    else { await tx('notes', 'readwrite', s => todo.forEach(n => s.put(n))); todo.forEach(remember); }
  },

  async deleteNote(id) {
    lastSaved.delete(id);
    if (backend === 'cloud') {
      const d = await noteRef(id).get();
      const count = d.exists ? d.data().inkChunks || 0 : 0;
      await noteRef(id).delete();
      for (let k = 0; k < count; k++) await chunkRef(id, k).delete();
    }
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
    if (backend === 'cloud') return cloud.db.collection('data/users/' + cloud.uid).doc('kv_' + key).set({ value: val, by: DEVICE });
    return tx('kv', 'readwrite', s => s.put(val, key));
  },
};

// Live updates from the user's other devices (account storage only).
// onNote(note) for a changed or new note, onRemove(id), onKV(key, value).
export function watch({ onNote, onRemove, onKV }) {
  if (backend !== 'cloud') return () => {};
  let first = true;
  return userColl().onSnapshot(snap => {
    if (first) { first = false; return; } // already loaded at startup
    for (const ch of snap.docChanges()) {
      const id = ch.doc.id;
      if (ch.type === 'removed') {
        if (id.startsWith('n_')) { lastSaved.delete(id.slice(2)); onRemove(id.slice(2)); }
        continue;
      }
      const data = ch.doc.data();
      if (!data || data.by === DEVICE) continue; // our own write coming back
      if (id.startsWith('n_')) {
        const nid = id.slice(2);
        (data.inkChunks ? readChunks(nid, data.inkChunks) : Promise.resolve([])).then(parts => {
          const note = unpack(data, parts);
          remember(note);
          onNote(note);
        }).catch(e => console.warn('Could not load a synced note', e));
      } else if (id.startsWith('kv_')) onKV(id.slice(3), data.value);
    }
  }, err => console.warn('Live updates stopped', err?.code));
}
