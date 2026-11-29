import { db, initStorage, watch } from './db.js';
import { BASE_WIDTH, drawStroke, setupInk, normalize, renderNote } from './ink.js';
import { fileNote, reweave, claudeSampler } from './ai.js';
import { initHome, refresh as refreshHome, onResize as homeResize, onTheme as homeTheme, refreshPanels, reloadWall } from './home.js';

const $ = id => document.getElementById(id);
const dark = matchMedia('(prefers-color-scheme: dark)');
// claude.ai can force a theme with data-theme; otherwise follow the system.
const systemDark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : dark.matches;
};
// The Appearance setting (Auto/Light/Dark) is applied as a class on <body>.
const isDark = () => {
  const b = document.body.classList;
  return b.contains('dk') ? true : b.contains('lt') ? false : systemDark();
};
let engine = 'key'; // 'claude' inside a claude.ai page (uses the viewer's plan), else 'key'
let claudeBlocked = false;
const inkColor = () => getComputedStyle(document.body).getPropertyValue('--ink').trim() || (isDark() ? '#ecebe6' : '#1d1d1f');
const DPR = () => window.devicePixelRatio || 1;

let notes = [];
let settings = { apiKey: '', fingerDraw: false };

// ---------- shared helpers ----------

const PALETTE_L = ['#c0703f', '#4f7f6b', '#5d6fa8', '#a8576f', '#8b7a3c', '#3f8597', '#7d5fa0', '#9a6a4e'];
const PALETTE_D = ['#e39a6c', '#7fb79d', '#93a5dc', '#d98ba2', '#c9b46e', '#6fbccc', '#b393d6', '#cf9e80'];
let clusterOrder = [];
function clusterColor(name) {
  if (!name) return isDark() ? '#6b6964' : '#b5b2aa';
  let i = clusterOrder.indexOf(name);
  if (i < 0) { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0; i = h; }
  const p = isDark() ? PALETTE_D : PALETTE_L;
  return p[i % p.length];
}

let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

function updateCount() {
  $('count').textContent = notes.length ? notes.length : '';
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const DAY = 864e5;

// Typed thoughts are drawn as text wherever handwriting would be drawn.
const TEXT_FONT = '17px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
function textLines(text, width = 320) {
  const m = document.createElement('canvas').getContext('2d'); m.font = TEXT_FONT;
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/)) {
      const t = line ? line + ' ' + w : w;
      if (m.measureText(t).width > width && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}
function drawNote(n, opts = {}) {
  if (n.kind !== 'text') return renderNote(n, opts);
  const { maxW = 600, maxH = 400, color = '#1d1d1b', bg = null, canvas } = opts;
  const lines = textLines(n.text).slice(0, 14);
  const W = n.w || 344, H = n.h || lines.length * 24 + 24;
  const scale = Math.min(maxW / W, maxH / H, 2);
  const c = canvas || document.createElement('canvas');
  c.width = Math.ceil(W * scale); c.height = Math.ceil(H * scale);
  const x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); }
  x.setTransform(scale, 0, 0, scale, 0, 0);
  x.font = TEXT_FONT; x.fillStyle = color; x.textBaseline = 'top';
  lines.forEach((l, i) => x.fillText(l, 12, 12 + i * 24));
  return c;
}


// ============================================================
// WRITE: the blank page
// ============================================================

const paper = $('paper');
const pctx = paper.getContext('2d');
// The stroke being written lives on its own layer and is redrawn whole on every
// Pencil sample, so it is always one smooth shape. On lift it is stamped onto the page.
const liveCanvas = $('live');
const lctx = liveCanvas.getContext('2d', { desynchronized: true });
let strokes = [];
let live = null; // { id, type, s }
const touches = new Map();
let pinchStart = 0;
let penSeen = false;    // once the Pencil shows up, fingers and palms never draw
let lastPenAt = 0;

function fitPaper() {
  const d = DPR();
  for (const [c, x] of [[paper, pctx], [liveCanvas, lctx]]) {
    c.width = innerWidth * d; c.height = innerHeight * d;
    x.setTransform(d, 0, 0, d, 0, 0);
  }
  redrawPaper();
}

function redrawPaper() {
  pctx.clearRect(0, 0, innerWidth, innerHeight);
  setupInk(pctx, inkColor());
  strokes.forEach(s => drawStroke(pctx, s));
  updateWriteBar();
}
let cleared = null; // last cleared page, so Undo can bring it back

function drawLive(predicted) {
  lctx.clearRect(0, 0, innerWidth, innerHeight);
  if (!live) return;
  setupInk(lctx, inkColor());
  drawStroke(lctx, live.s, predicted);
}

function canDraw(e) {
  if (e.pointerType === 'pen' || e.pointerType === 'mouse') return true;
  return e.pointerType === 'touch' && settings.fingerDraw && !penSeen;
}

const pressure = e => (e.pointerType === 'pen' ? (e.pressure > 0 ? e.pressure : 0.35) : 0.4);

function addPoint(ev) {
  const pts = live.s.pts, last = pts[pts.length - 1];
  const x = ev.clientX, y = ev.clientY;
  if (last && Math.hypot(x - last[0], y - last[1]) < 0.35) { last[2] = Math.max(last[2], pressure(ev)); return; }
  pts.push([x, y, pressure(ev)]);
}

function startStroke(e) {
  try { paper.setPointerCapture(e.pointerId); } catch {}
  live = { id: e.pointerId, type: e.pointerType, s: { w: BASE_WIDTH, pts: [] } };
  addPoint(e);
  drawLive();
  $('writeHint').classList.add('gone');
}

function commitStroke() {
  if (!live) return;
  if (live.s.pts.length) {
    strokes.push(live.s);
    setupInk(pctx, inkColor());
    drawStroke(pctx, live.s);
  }
  live = null;
  drawLive();
  updateWriteBar();
}

paper.addEventListener('pointerdown', e => {
  if (e.pointerType === 'pen') {
    penSeen = true; lastPenAt = performance.now();
    // The Pencil always wins: a palm or finger stroke already in progress is thrown away.
    if (live && live.type !== 'pen') { live = null; drawLive(); }
    touches.clear(); pinchStart = 0;
  }
  if (canDraw(e) && !live) { startStroke(e); return; }
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) pinchStart = spread();
  }
});

paper.addEventListener('pointermove', e => {
  if (live && e.pointerId === live.id) {
    const evs = e.getCoalescedEvents?.() || [];
    (evs.length ? evs : [e]).forEach(addPoint);
    // Draw a few predicted samples ahead of the nib to hide latency (they are not kept).
    const pred = (e.getPredictedEvents?.() || []).slice(0, 3).map(p => [p.clientX, p.clientY, pressure(p)]);
    drawLive(pred);
    if (live.type === 'pen') lastPenAt = performance.now();
    return;
  }
  if (touches.has(e.pointerId)) {
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    // Pinch in on the page = step back to see the web. Never while the Pencil is in use.
    const quiet = performance.now() - lastPenAt > 600;
    if (quiet && !live && touches.size === 2 && pinchStart && spread() < pinchStart * 0.62) {
      touches.clear(); pinchStart = 0; showHome();
    }
  }
});

function endPointer(e) {
  if (live && e.pointerId === live.id) {
    if (e.type === 'pointerup') addPoint(e);
    commitStroke();
  }
  touches.delete(e.pointerId);
  if (touches.size < 2) pinchStart = 0;
}
paper.addEventListener('pointerup', endPointer);
paper.addEventListener('pointercancel', endPointer);
paper.addEventListener('lostpointercapture', endPointer);

// iPadOS Safari otherwise claims Pencil drags for text selection, Scribble and the
// magnifier, and cancels the stroke a few pixels in. Owning every touch on the page stops that.
for (const t of ['touchstart', 'touchmove', 'touchend']) {
  paper.addEventListener(t, ev => ev.preventDefault(), { passive: false });
}
document.addEventListener('gesturestart', ev => ev.preventDefault());
document.addEventListener('dblclick', ev => ev.preventDefault(), { passive: false });

function spread() {
  const [a, b] = [...touches.values()];
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

// Pencil or keyboard. Loom remembers which you used last; a laptop starts on the keyboard.
const writeText = $('writeText');
let writeMode = 'pen', clearedText = null;
function setWriteMode(m, save = true) {
  writeMode = m;
  $('write').classList.toggle('typing', m === 'type');
  writeText.hidden = m !== 'type';
  $('modePen').classList.toggle('on', m === 'pen');
  $('modeType').classList.toggle('on', m === 'type');
  $('undo').hidden = m === 'type';
  updateWriteBar();
  if (m === 'type') setTimeout(() => writeText.focus({ preventScroll: true }), 50);
  if (save && settings.writeMode !== m) { settings.writeMode = m; db.set('settings', settings).catch(() => {}); }
}
function updateWriteBar() {
  const has = writeMode === 'type' ? !!writeText.value.trim() : strokes.length > 0;
  document.querySelector('.w-bar').classList.toggle('empty', !has && !(writeMode === 'pen' && cleared));
  $('writeHint').classList.toggle('gone', writeMode === 'type' || strokes.length > 0);
}
$('modePen').onclick = () => setWriteMode('pen');
$('modeType').onclick = () => setWriteMode('type');
writeText.addEventListener('input', () => { clearedText = null; updateWriteBar(); });
writeText.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('file').click(); } });

$('undo').onclick = () => {
  if (strokes.length) strokes.pop();
  else if (cleared) { strokes = cleared; cleared = null; }
  redrawPaper();
};
$('clearPage').onclick = () => {
  if (writeMode === 'type') {
    if (!writeText.value.trim()) { if (clearedText) { writeText.value = clearedText; clearedText = null; updateWriteBar(); } return; }
    clearedText = writeText.value; writeText.value = ''; updateWriteBar();
    toast('cleared · tap the bin again to bring it back');
    return;
  }
  if (!strokes.length) return;
  cleared = strokes; strokes = []; redrawPaper();
  toast('page cleared · undo brings it back');
};

$('file').onclick = async () => {
  if (writeMode === 'type') {
    const v = writeText.value.trim();
    if (!v) return;
    try { await addTextNote(v); } catch (e) { console.error(e); toast(`couldn't save · ${saveError(e)}`, 5000); return; }
    writeText.value = ''; clearedText = null; updateWriteBar(); writeText.focus({ preventScroll: true });
    return;
  }
  if (!strokes.length) return;
  const n = normalize(strokes);
  const note = {
    id: uid(), created: Date.now(), kind: 'ink', strokes: n.strokes, w: n.w, h: n.h,
    source: settings.source || '', rung: 1, due: null, reps: [],
    status: 'pending', text: '', summary: '', cluster: '', links: [],
  };
  try { await db.putNote(note); }
  catch (e) { console.error(e); toast(`couldn't save · ${saveError(e)}`, 5000); return; } // the ink stays on the page
  notes.push(note); cleared = null;
  // Let the page clear with a small exhale.
  paper.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96) translateY(-12px)' }],
    { duration: 380, easing: 'ease-in' }).onfinish = () => { strokes = []; redrawPaper(); };
  updateCount();
  web.dirty = true;
  toast('kept');
  processQueue();
};

async function addTextNote(text) {
  const lines = textLines(text).slice(0, 14);
  const note = {
    id: uid(), created: Date.now(), kind: 'text', strokes: [], w: 344, h: lines.length * 24 + 24,
    source: settings.source || '', rung: 1, due: null, reps: [],
    status: 'pending', text, summary: '', cluster: '', links: [],
  };
  await db.putNote(note); // throws on failure; the caller keeps the text
  notes.push(note);
  updateCount();
  web.dirty = true;
  toast('kept');
  processQueue();
}

// Remember notes get the question ladder; thoughts and to-dos are filed without reps.
function applyType(n, type, byUser = false) {
  n.type = type;
  if (byUser) n.typeSet = true;
  if (type === 'remember') { n.rung ||= 1; if (!n.due) n.due = Math.max(Date.now(), n.created + DAY); }
  else n.due = null;
  if (type === 'todo' && n.done === undefined) n.done = false;
}

function saveError(e) {
  const c = e?.code;
  if (c === 'quota_exceeded') return 'your Loom storage is full';
  if (c === 'invalid_argument') return 'that note was too large to save';
  if (c === 'revoked' || c === 'not_granted') return 'Loom lost access to your account storage, reload the page';
  return navigator.onLine ? (e?.message || 'try again') : 'you\'re offline';
}

// ============================================================
// AI queue: file pending notes one at a time
// ============================================================

let processing = false;
async function processQueue() {
  if (processing) return;
  if (engine === 'key' && !settings.apiKey) {
    if (notes.some(n => n.status === 'pending')) toast('kept · add an API key to sort it');
    return;
  }
  if (engine === 'claude' && claudeBlocked) {
    toast('kept · allow Claude in this page to sort it');
    return;
  }
  processing = true;
  try {
    for (const note of notes.filter(n => n.status === 'pending')) {
      try {
        const others = notes.filter(n => n.id !== note.id);
        const out = await fileNote(settings.apiKey, note, others);
        Object.assign(note, { text: out.text, summary: out.summary, cluster: out.cluster, links: out.links, status: 'done',
          todos: out.todos.map(t => ({ text: t, done: false })) });
        if (!note.typeSet) { note.due = null; applyType(note, out.type); }
        placeNear(note);
        await db.putNote(note);
        web.dirty = true; web.heat(0.6); refreshHome();
        const extra = out.links.length ? ` · ${out.links.length} link${out.links.length > 1 ? 's' : ''}` : '';
        toast(`${out.cluster}${extra}`);
      } catch (err) {
        console.error(err);
        const code = err.code;
        if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed', 'images_unavailable'].includes(code)) {
          claudeBlocked = true;
          toast(code === 'not_granted' ? 'kept · allow Claude in this page to sort it' : 'kept · Claude can\'t read images here');
        } else if (code === 'rate_limited') toast('kept · Claude is busy, try again later');
        else if (code === 'session_expired') toast('kept · sign in to Claude again');
        else toast(navigator.onLine ? `couldn't sort yet · ${err.message?.slice(0, 60) || 'error'}` : 'kept · will sort when online');
        break;
      }
    }
  } finally { processing = false; }
}
addEventListener('online', () => { if (engine === 'key') processQueue(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && engine === 'key') processQueue(); });

// Drop a freshly sorted note beside its cluster or its strongest link.
function placeNear(note) {
  const anchor = notes.find(n => n.id === note.links[0]?.id && n.x != null)
    || notes.find(n => n !== note && n.cluster === note.cluster && n.x != null);
  const a = Math.random() * Math.PI * 2;
  if (anchor) { note.x = anchor.x + Math.cos(a) * 140; note.y = anchor.y + Math.sin(a) * 140; }
}

// ============================================================
// WEB: the map of every thought
// ============================================================

const map = $('map');
const mctx = map.getContext('2d');
const NODE_W = 160; // world units for a note's longest side

const web = {
  cam: { x: 0, y: 0, k: 1 }, // screen = world * k + (x, y)
  alpha: 0, dirty: true, running: false, selected: null, query: '', fitted: false,
  sprites: new Map(), edges: [], spriteTheme: null,
  heat(a = 1) { this.alpha = Math.max(this.alpha, a); this.kick(); },
  kick() { if (!this.running && $('web').classList.contains('active')) { this.running = true; requestAnimationFrame(frame); } },
};

function fitMap() {
  const d = DPR();
  map.width = innerWidth * d; map.height = innerHeight * d;
  web.kick();
}

// Sorted thoughts show as clean text cards in their own words; unsorted handwriting shows as ink.
const asCard = n => !!(n.text || '').trim() && (n.status === 'done' || n.kind === 'text');

function nodeSize(n) {
  if (asCard(n)) { const c = sprite(n); return [NODE_W, NODE_W * c.height / c.width]; }
  const s = NODE_W / Math.max(n.w || 1, n.h || 1);
  return [(n.w || 1) * s, (n.h || 1) * s];
}

function cardSprite(n) {
  const S = 2, W = NODE_W * S, pad = 14 * S, lh = 19 * S, maxLines = 4;
  const m = document.createElement('canvas').getContext('2d');
  m.font = `${13 * S}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
  const words = String(n.text).replace(/\s+/g, ' ').trim().split(' ');
  const lines = []; let line = '', indent = 12 * S;
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (m.measureText(t).width > W - pad * 2 - (lines.length ? 0 : indent) && line) { lines.push(line); line = w; if (lines.length === maxLines) break; }
    else line = t;
  }
  if (lines.length < maxLines && line) lines.push(line);
  else if (lines.length === maxLines) lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…';
  const H = pad * 2 + lines.length * lh - 4 * S;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), dk = isDark();
  x.fillStyle = dk ? '#232326' : '#ffffff';
  x.strokeStyle = dk ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.07)'; x.lineWidth = 1.5;
  x.beginPath(); x.roundRect(1, 1, W - 2, H - 2, 14 * S); x.fill(); x.stroke();
  x.fillStyle = clusterColor(n.cluster);
  x.beginPath(); x.arc(pad + 3 * S, pad + 7 * S, 3.5 * S, 0, Math.PI * 2); x.fill();
  x.font = m.font; x.fillStyle = dk ? '#ecebe6' : '#1d1d1f'; x.textBaseline = 'top';
  lines.forEach((l, i) => x.fillText(l, pad + (i ? 0 : indent), pad + i * lh));
  return c;
}

function sprite(n) {
  const theme = isDark() ? 'd' : 'l';
  if (web.spriteTheme !== theme) { web.sprites.clear(); web.spriteTheme = theme; }
  let c = web.sprites.get(n.id);
  if (!c) { c = asCard(n) ? cardSprite(n) : drawNote(n, { maxW: 360, maxH: 360, color: inkColor() }); web.sprites.set(n.id, c); }
  return c;
}

function rebuild() {
  const byId = new Map(notes.map(n => [n.id, n]));
  const seen = new Set();
  web.edges = [];
  for (const n of notes) for (const l of n.links || []) {
    const m = byId.get(l.id); if (!m) continue;
    const key = n.id < m.id ? n.id + m.id : m.id + n.id;
    if (seen.has(key)) continue; seen.add(key);
    web.edges.push({ a: n, b: m, reason: l.reason });
  }
  // Seed positions for anything new.
  notes.forEach((n, i) => {
    if (n.x == null) {
      const a = i * 2.39996, r = 60 * Math.sqrt(i + 1);
      n.x = Math.cos(a) * r; n.y = Math.sin(a) * r;
    }
    n.vx = n.vx || 0; n.vy = n.vy || 0;
  });
  clusterOrder = [...new Set(notes.map(n => n.cluster).filter(Boolean))];
  web.dirty = false;
}

function clusterCentres() {
  const c = new Map();
  for (const n of notes) {
    if (!n.cluster) continue;
    const e = c.get(n.cluster) || { x: 0, y: 0, n: 0, top: Infinity };
    e.x += n.x; e.y += n.y; e.n++; e.top = Math.min(e.top, n.y - nodeSize(n)[1] / 2);
    c.set(n.cluster, e);
  }
  for (const e of c.values()) { e.x /= e.n; e.y /= e.n; }
  return c;
}

function simulate() {
  const N = notes.length; if (!N) return;
  const a = web.alpha;
  // Repulsion
  for (let i = 0; i < N; i++) {
    const p = notes[i];
    for (let j = i + 1; j < N; j++) {
      const q = notes[j];
      let dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy;
      if (d2 > 250000) continue;
      if (d2 < 1) { dx = Math.random() - .5; dy = Math.random() - .5; d2 = 1; }
      const f = 9000 / d2 * a, d = Math.sqrt(d2);
      p.vx -= dx / d * f; p.vy -= dy / d * f; q.vx += dx / d * f; q.vy += dy / d * f;
    }
  }
  // Links pull together
  for (const e of web.edges) {
    const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.hypot(dx, dy) || 1;
    const f = (d - 230) * 0.004 * a;
    e.a.vx += dx / d * f; e.a.vy += dy / d * f; e.b.vx -= dx / d * f; e.b.vy -= dy / d * f;
  }
  // Each cluster has a home on a ring; its thoughts gather there.
  const R = clusterOrder.length < 2 ? 0 : 140 + 80 * clusterOrder.length;
  for (const n of notes) {
    const i = clusterOrder.indexOf(n.cluster);
    if (i >= 0) {
      const ang = i / clusterOrder.length * Math.PI * 2 - Math.PI / 2;
      n.vx += (Math.cos(ang) * R - n.x) * 0.015 * a; n.vy += (Math.sin(ang) * R - n.y) * 0.015 * a;
    } else { n.vx -= n.x * 0.01 * a; n.vy -= n.y * 0.01 * a; }
  }
  for (const n of notes) {
    if (n === web.dragging) { n.vx = n.vy = 0; continue; }
    n.vx *= 0.6; n.vy *= 0.6;
    n.x += Math.max(-40, Math.min(40, n.vx)); n.y += Math.max(-40, Math.min(40, n.vy));
  }
  // Notes are wide: keep their boxes from overlapping.
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N; i++) {
    const p = notes[i], [pw, ph] = nodeSize(p);
    for (let j = i + 1; j < N; j++) {
      const q = notes[j], [qw, qh] = nodeSize(q);
      const dx = q.x - p.x, dy = q.y - p.y;
      const ox = (pw + qw) / 2 + 28 - Math.abs(dx), oy = (ph + qh) / 2 + 22 - Math.abs(dy);
      if (ox <= 0 || oy <= 0) continue;
      const pm = p === web.dragging ? 0 : q === web.dragging ? 1 : 0.5;
      if (oy < ox) { const m = (dy >= 0 ? 1 : -1) * oy; p.y -= m * pm; q.y += m * (1 - pm); }
      else { const m = (dx >= 0 ? 1 : -1) * ox; p.x -= m * pm; q.x += m * (1 - pm); }
    }
  }
  web.alpha *= 0.985;
  if (web.alpha < 0.01) { web.alpha = 0; savePositions(); }
}

let saveTimer;
function savePositions() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => db.putNotes(notes.map(({ vx, vy, ...n }) => n)), 400);
}

function matches(n) {
  const q = web.query; if (!q) return true;
  return [n.text, n.summary, n.cluster].some(s => s && s.toLowerCase().includes(q));
}

function linkedTo(n) {
  const s = new Set();
  for (const e of web.edges) { if (e.a === n) s.add(e.b); if (e.b === n) s.add(e.a); }
  return s;
}

function zoomToFit(animate = false) {
  if (!notes.length) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of notes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
  const pad = 160, top = 70; // leave room for the search bar
  const k = Math.min(innerWidth / (x1 - x0 + pad * 2), (innerHeight - top) / (y1 - y0 + pad * 2), 1.4);
  flyTo({ k, x: innerWidth / 2 - (x0 + x1) / 2 * k, y: top + (innerHeight - top) / 2 - (y0 + y1) / 2 * k }, animate);
}

function flyTo(target, animate = true) {
  if (!animate) { Object.assign(web.cam, target); web.kick(); return; }
  const from = { ...web.cam }, t0 = performance.now();
  web.flying = t => {
    const u = Math.min(1, (t - t0) / 450), e = 1 - Math.pow(1 - u, 3);
    for (const k of ['x', 'y', 'k']) web.cam[k] = from[k] + (target[k] - from[k]) * e;
    if (u >= 1) web.flying = null;
  };
  web.kick();
}

function focusNote(n) {
  const k = Math.max(web.cam.k, 1.1);
  flyTo({ k, x: innerWidth / 2 - n.x * k, y: innerHeight / 2 - n.y * k });
}

function frame(t) {
  if (!$('web').classList.contains('active')) { web.running = false; return; }
  if (web.dirty) rebuild();
  if (web.alpha > 0) simulate();
  if (web.flying) web.flying(t);
  draw();
  if (web.alpha > 0 || web.flying || web.gesture) requestAnimationFrame(frame);
  else web.running = false;
}

function draw() {
  const d = DPR(), { x, y, k } = web.cam;
  mctx.setTransform(1, 0, 0, 1, 0, 0);
  mctx.clearRect(0, 0, map.width, map.height);
  mctx.setTransform(d * k, 0, 0, d * k, d * x, d * y);

  const sel = web.selected, near = sel ? linkedTo(sel) : null;
  const dim = n => (sel && n !== sel && !near.has(n)) || !matches(n);
  const ink = inkColor();

  // Connections
  mctx.lineCap = 'round';
  for (const e of web.edges) {
    const hot = sel && (e.a === sel || e.b === sel);
    mctx.strokeStyle = hot ? clusterColor(sel.cluster) : ink;
    mctx.globalAlpha = hot ? 0.7 : (sel || web.query ? 0.05 : 0.13);
    mctx.lineWidth = (hot ? 1.6 : 1) / Math.min(k, 1);
    mctx.beginPath();
    const mx = (e.a.x + e.b.x) / 2 + (e.b.y - e.a.y) * 0.08, my = (e.a.y + e.b.y) / 2 - (e.b.x - e.a.x) * 0.08;
    mctx.moveTo(e.a.x, e.a.y); mctx.quadraticCurveTo(mx, my, e.b.x, e.b.y); mctx.stroke();
  }

  // Notes
  const far = k < 0.32;
  for (const n of notes) {
    const [w, h] = nodeSize(n);
    mctx.globalAlpha = dim(n) ? 0.12 : (n.status === 'pending' ? 0.45 : 1);
    if (far) {
      mctx.fillStyle = clusterColor(n.cluster);
      mctx.beginPath(); mctx.arc(n.x, n.y, 7 / k * 0.6, 0, Math.PI * 2); mctx.fill();
    } else {
      mctx.drawImage(sprite(n), n.x - w / 2, n.y - h / 2, w, h);
      if (!asCard(n)) {
        mctx.fillStyle = clusterColor(n.cluster);
        mctx.beginPath(); mctx.arc(n.x - w / 2 - 6, n.y - h / 2 + 8, 3, 0, Math.PI * 2); mctx.fill();
      }
      if (n === sel) {
        mctx.strokeStyle = '#0A84FF'; mctx.globalAlpha = 0.9; mctx.lineWidth = 2 / Math.max(k, .5);
        mctx.beginPath(); mctx.roundRect(n.x - w / 2 - 4, n.y - h / 2 - 4, w + 8, h + 8, 16); mctx.stroke();
      }
    }
  }

  // Cluster names float above their groups
  mctx.globalAlpha = sel || web.query ? 0.35 : 0.85;
  const fs = Math.max(15, 15 / k);
  mctx.font = `600 ${fs}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
  mctx.textAlign = 'center';
  for (const [name, c] of clusterCentres()) {
    mctx.fillStyle = clusterColor(name);
    mctx.fillText(name, c.x, (far ? c.y - 20 / k : c.top - 20));
  }
  mctx.globalAlpha = 1;
  $('empty').classList.toggle('hidden', notes.length > 0);
}

function hit(sx, sy) {
  const { x, y, k } = web.cam, wx = (sx - x) / k, wy = (sy - y) / k;
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i], [w, h] = nodeSize(n), pad = k < 0.32 ? 14 / k : 10;
    if (Math.abs(wx - n.x) < w / 2 + pad && Math.abs(wy - n.y) < h / 2 + pad) return n;
  }
  return null;
}

// --- map gestures: one finger pans, two pinch, tap opens a thought, long-press drags it ---
const mp = new Map();
let g = null;
map.addEventListener('pointerdown', e => {
  map.setPointerCapture(e.pointerId);
  mp.set(e.pointerId, [e.clientX, e.clientY]);
  web.flying = null;
  if (mp.size === 1) {
    const n = hit(e.clientX, e.clientY);
    g = { mode: 'pan', sx: e.clientX, sy: e.clientY, cam: { ...web.cam }, moved: false, node: n, t: performance.now() };
    g.hold = n && setTimeout(() => { if (g && !g.moved) { g.mode = 'drag'; web.dragging = n; } }, 380);
  } else if (mp.size === 2) {
    clearTimeout(g?.hold);
    const [a, b] = [...mp.values()];
    g = { mode: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]), c0: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cam: { ...web.cam }, moved: true };
  }
  web.gesture = true; web.kick();
});
map.addEventListener('pointermove', e => {
  if (!mp.has(e.pointerId) || !g) return;
  mp.set(e.pointerId, [e.clientX, e.clientY]);
  if (g.mode === 'pan') {
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (Math.hypot(dx, dy) > 6) { g.moved = true; clearTimeout(g.hold); }
    if (g.moved) { web.cam.x = g.cam.x + dx; web.cam.y = g.cam.y + dy; }
  } else if (g.mode === 'drag') {
    const n = web.dragging;
    n.x = (e.clientX - web.cam.x) / web.cam.k; n.y = (e.clientY - web.cam.y) / web.cam.k;
    web.heat(0.25);
  } else if (g.mode === 'pinch' && mp.size === 2) {
    const [a, b] = [...mp.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const k = Math.max(0.08, Math.min(4, g.cam.k * d / g.d0));
    const wx = (g.c0[0] - g.cam.x) / g.cam.k, wy = (g.c0[1] - g.cam.y) / g.cam.k;
    Object.assign(web.cam, { k, x: c[0] - wx * k, y: c[1] - wy * k });
  }
});
function mapUp(e) {
  if (!mp.has(e.pointerId)) return;
  mp.delete(e.pointerId);
  if (g?.mode === 'pan' && !g.moved && mp.size === 0) {
    clearTimeout(g.hold);
    if (g.node) openSheet(g.node);
    else {
      web.selected = null;
      if (performance.now() - (web.lastTap || 0) < 320) zoomToFit(true); // double-tap: see everything
      web.lastTap = performance.now();
    }
  }
  if (g?.mode === 'drag') { web.dragging = null; web.heat(0.3); }
  if (mp.size === 0) { g = null; web.gesture = false; }
  else if (mp.size === 1) { const [p] = [...mp.values()]; g = { mode: 'pan', sx: p[0], sy: p[1], cam: { ...web.cam }, moved: true }; }
  web.kick();
}
map.addEventListener('pointerup', mapUp);
map.addEventListener('pointercancel', mapUp);
map.addEventListener('wheel', e => {
  e.preventDefault();
  const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
  const k = Math.max(0.08, Math.min(4, web.cam.k * f));
  const wx = (e.clientX - web.cam.x) / web.cam.k, wy = (e.clientY - web.cam.y) / web.cam.k;
  Object.assign(web.cam, { k, x: e.clientX - wx * k, y: e.clientY - wy * k });
  web.kick();
}, { passive: false });

// ---------- view switching ----------

function showView(id) {
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('active', v.id === id);
}
function showHome() { closeSheets(); showView('home'); refreshHome(); }
function showWeb(area) {
  closeSheets();
  showView('web');
  if (typeof area === 'string') { $('search').value = area; web.query = area.toLowerCase(); }
  if (web.dirty) rebuild();
  if (!web.fitted) {
    // First visit: let the layout settle invisibly, then frame it.
    web.alpha = 1; for (let i = 0; i < 300 && web.alpha > 0; i++) simulate();
    zoomToFit(false); web.fitted = true;
  }
  web.heat(0.3);
}
function showWrite(mode) {
  closeSheets(); showView('write');
  setWriteMode(typeof mode === 'string' ? mode : writeMode, typeof mode === 'string');
  const src = settings.source || '';
  $('writeSrc').hidden = !src; $('writeSrc').textContent = src;
}
$('toWeb').onclick = showHome;
$('toWrite').onclick = showHome;

$('search').addEventListener('input', e => { web.query = e.target.value.trim().toLowerCase(); web.selected = null; web.kick(); });
$('search').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const n = notes.find(matches); if (n && web.query) { focusNote(n); e.target.blur(); }
});

// ---------- thought detail ----------

function openSheet(n) {
  web.selected = n; web.kick();
  const ink = $('sheetInk'), toggle = $('sheetInkToggle');
  const hasText = asCard(n), isInk = n.kind !== 'text';
  if (isInk) { drawNote(n, { maxW: 1100, maxH: 520, color: inkColor(), canvas: ink }); ink.style.aspectRatio = `${ink.width} / ${ink.height}`; }
  $('sheetText').textContent = hasText ? n.text : '';
  ink.hidden = !(isInk && !hasText);
  toggle.hidden = !(isInk && hasText);
  toggle.textContent = 'Show handwriting';
  toggle.onclick = () => { ink.hidden = !ink.hidden; toggle.textContent = ink.hidden ? 'Show handwriting' : 'Hide handwriting'; };
  $('sheetSource').textContent = n.status === 'pending' ? 'Loom will read this shortly.' : (n.source ? `From ${n.source}` : '');
  const chip = $('sheetCluster');
  chip.textContent = n.cluster || (n.status === 'pending' ? 'not sorted yet' : '');
  chip.style.background = n.cluster ? clusterColor(n.cluster) + '22' : 'transparent';
  chip.style.color = clusterColor(n.cluster);
  $('sheetDate').textContent = new Date(n.created).toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });

  const box = $('sheetLinks'); box.innerHTML = '';
  const conns = web.edges.filter(e => e.a === n || e.b === n).map(e => ({ other: e.a === n ? e.b : e.a, reason: e.reason }));
  if (conns.length) {
    const h = document.createElement('h3'); h.textContent = 'Connected'; box.append(h);
    for (const c of conns) {
      const b = document.createElement('button'); b.className = 'lk';
      const t = document.createElement('b'); t.textContent = (c.other.text || '').replace(/\s+/g, ' ').slice(0, 90) || 'A thought';
      const r = document.createElement('span'); r.textContent = c.reason;
      b.append(t, r);
      b.onclick = () => { focusNote(c.other); openSheet(c.other); };
      box.append(b);
    }
  }
  const seg = $('sheetType');
  seg.hidden = n.status !== 'done';
  const cur = n.type || 'remember';
  for (const b of seg.querySelectorAll('span')) {
    b.classList.toggle('on', b.dataset.t === cur);
    b.onclick = async () => {
      if ((n.type || 'remember') === b.dataset.t) return;
      applyType(n, b.dataset.t, true);
      try { await db.putNote(n); } catch (e) { toast(`couldn't save · ${saveError(e)}`); }
      for (const x of seg.querySelectorAll('span')) x.classList.toggle('on', x === b);
      toast(b.dataset.t === 'remember' ? 'added to your reps' : b.dataset.t === 'todo' ? 'moved to your to-do list' : 'kept as a thought, no reps');
      refreshHome();
    };
  }
  const acts = $('sheetTodos'); acts.innerHTML = '';
  if ((n.todos || []).length) {
    const h = document.createElement('h3'); h.textContent = 'Actions'; acts.append(h);
    for (const t of n.todos) { const p = document.createElement('p'); p.className = 'act-line' + (t.done ? ' done' : ''); p.textContent = t.text; acts.append(p); }
  }

  const del = $('sheetDelete');
  del.textContent = 'Delete'; delete del.dataset.armed;
  del.onclick = async () => {
    if (!del.dataset.armed) {
      del.dataset.armed = '1'; del.textContent = 'Tap again to delete for good';
      setTimeout(() => { delete del.dataset.armed; del.textContent = 'Delete'; }, 4000);
      return;
    }
    notes = notes.filter(m => m !== n);
    notes.forEach(m => { m.links = (m.links || []).filter(l => l.id !== n.id); });
    await db.deleteNote(n.id); await db.putNotes(notes.map(({ vx, vy, ...m }) => m));
    web.sprites.delete(n.id); web.selected = null; web.dirty = true; updateCount();
    closeSheets(); web.heat(0.4);
  };
  $('sheet').classList.remove('hidden');
}

function closeSheets() {
  $('sheet').classList.add('hidden');
  $('settings').classList.add('hidden');
  web.selected = null; web.kick();
}
for (const id of ['sheet', 'settings']) $(id).addEventListener('click', e => { if (e.target.id === id) closeSheets(); });

// ---------- settings ----------

$('menu').onclick = () => {
  $('apiKey').value = settings.apiKey;
  $('fingerDraw').checked = settings.fingerDraw;
  const waiting = notes.filter(n => n.status === 'pending').length;
  for (const b of document.querySelectorAll('[data-wall]')) b.classList.toggle('on', b.dataset.wall === (settings.wallpaper || 'bloom'));
  for (const b of document.querySelectorAll('[data-look]')) b.classList.toggle('on', b.dataset.look === (settings.appearance || 'auto'));
  $('status').textContent = `${notes.length} thoughts · ${waiting} waiting to be sorted`;
  $('sortNow').classList.toggle('hidden', !waiting);
  $('settings').classList.remove('hidden');
};
$('apiKey').addEventListener('change', async e => {
  settings.apiKey = e.target.value.trim(); await db.set('settings', settings);
  $('status').textContent = settings.apiKey ? 'Key saved on this device.' : 'Key removed.';
  processQueue();
});
$('fingerDraw').addEventListener('change', async e => { settings.fingerDraw = e.target.checked; await db.set('settings', settings); });

$('sortNow').onclick = () => { claudeBlocked = false; closeSheets(); processQueue(); };

$('reweave').onclick = async () => {
  if (engine === 'key' && !settings.apiKey) { $('status').textContent = 'Add an API key first.'; return; }
  if (notes.filter(n => n.status === 'done').length < 3) { $('status').textContent = 'Write a few more thoughts first.'; return; }
  $('status').textContent = 'Re-weaving… this can take a minute.';
  try {
    const out = await reweave(settings.apiKey, notes);
    const byId = new Map(notes.map(n => [n.id, n]));
    for (const c of out.clusters) for (const id of c.ids) if (byId.has(id)) byId.get(id).cluster = c.name;
    for (const t of out.types || []) { const n = byId.get(t.id); if (n && !n.typeSet && n.type !== t.type) applyType(n, t.type); }
    let added = 0;
    for (const l of out.links) {
      const a = byId.get(l.a), b = byId.get(l.b); if (!a || !b || a === b) continue;
      if ((a.links || []).some(x => x.id === b.id) || (b.links || []).some(x => x.id === a.id)) continue;
      (a.links ||= []).push({ id: b.id, reason: l.reason }); added++;
    }
    await db.putNotes(notes.map(({ vx, vy, ...n }) => n));
    web.dirty = true; web.heat(1);
    $('status').textContent = `Done · ${out.clusters.length} clusters · ${added} new connections.`;
  } catch (err) {
    console.error(err);
    $('status').textContent = `Couldn't re-weave: ${err.message}`;
  }
};

$('exportBtn').onclick = async () => {
  const data = JSON.stringify({ app: 'loom', version: 1, exported: new Date().toISOString(),
    notes: notes.map(({ vx, vy, ...n }) => n) });
  const filename = `loom-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const downloads = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
  if (downloads) {
    try { await downloads.save({ filename, data: new Blob([data], { type: 'application/json' }) }); $('status').textContent = 'Backup saved.'; }
    catch { $('status').textContent = 'Backup not saved.'; }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== 'loom' || !Array.isArray(data.notes)) throw new Error('Not a Loom backup.');
    const have = new Set(notes.map(n => n.id));
    const fresh = data.notes.filter(n => !have.has(n.id));
    notes.push(...fresh); await db.putNotes(fresh);
    web.dirty = true; web.fitted = false; updateCount();
    $('status').textContent = `Restored ${fresh.length} thoughts.`;
  } catch (err) { $('status').textContent = err.message; }
  e.target.value = '';
});

// ---------- boot ----------

addEventListener('resize', () => { fitPaper(); fitMap(); homeResize(); });
const retheme = () => { redrawPaper(); web.sprites.clear(); web.kick(); homeTheme(); };
dark.addEventListener('change', retheme);
new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

(async () => {
  fitPaper(); fitMap();
  await initStorage();
  if (await claudeSampler()) {
    engine = 'claude';
    $('keyField').classList.add('hidden');
    $('engineNote').textContent = 'Sorted by Claude on your plan. Your notes are kept privately in your Claude account.';
  }
  settings = { ...settings, ...(await db.get('settings').catch(() => null)) };
  notes = (await db.allNotes()).sort((a, b) => a.created - b.created);
  for (const n of notes) { // older notes predate the ladder
    n.kind ||= 'ink'; n.reps ||= []; n.todos ||= [];
    if (n.status === 'done') { n.rung ||= 1; n.due ||= n.created + DAY; }
  }
  fitPaper(); fitMap(); updateCount();
  await initHome({
    notes: () => notes,
    db,
    settings: () => settings,
    saveSettings: async patch => { settings = { ...settings, ...patch }; await db.set('settings', settings); },
    apiKey: () => settings.apiKey,
    isDark: systemDark,
    onAppearance: () => retheme(),
    addTextNote,
    saveError,
    applyType,
    showHome, showWrite, showWeb,
    openSheet,
    openSettings: () => $('menu').onclick(),
    toast,
  });
  retheme(); // paper, ink and cards follow the Appearance setting
  setWriteMode(settings.writeMode || (matchMedia('(hover: hover) and (pointer: fine)').matches ? 'type' : 'pen'), false);

  // Live updates: what you write on one device appears on the others that are open.
  let redraw = 0;
  const changed = () => {
    cancelAnimationFrame(redraw);
    redraw = requestAnimationFrame(() => { web.dirty = true; updateCount(); refreshHome(); web.kick(); });
  };
  watch({
    onNote: remote => {
      remote.kind ||= 'ink'; remote.reps ||= [];
      const mine = notes.find(n => n.id === remote.id);
      if (mine) Object.assign(mine, remote); else { notes.push(remote); notes.sort((a, b) => a.created - b.created); }
      web.sprites.delete(remote.id);
      changed();
    },
    onRemove: id => {
      if (!notes.some(n => n.id === id)) return;
      notes = notes.filter(n => n.id !== id);
      web.sprites.delete(id);
      changed();
    },
    onKV: (key, value) => {
      if (key === 'settings' && value) { const keep = settings.apiKey; settings = { ...settings, ...value, apiKey: keep }; reloadWall(); refreshHome(); }
      else if (key === 'wallpaper') reloadWall();
      else if (key === 'gap' || key === 'hard') refreshPanels();
    },
  });
  if (engine === 'key') processQueue();
  if (!window.claude && 'serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
