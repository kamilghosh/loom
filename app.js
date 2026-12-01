import { db, initStorage, watch } from './db.js';
import { normalize, renderNote } from './ink.js';
import { addSource, clearSource } from './home.js';
import { InkSurface } from './surface.js';
import { fileNote, reweave, claudeSampler, askAbout } from './ai.js';
import { initHome, replyTo, refresh as refreshHome, onResize as homeResize, onTheme as homeTheme, refreshPanels, reloadWall, nameSourceFromNote, getGoals, addGoals } from './home.js';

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
  const o = typeof msg === 'string' ? { title: msg } : msg;
  const t = $('toast'), mini = $('tMini');
  $('tTitle').textContent = o.title.charAt(0).toUpperCase() + o.title.slice(1);
  $('tSub').textContent = o.sub || '';
  mini.innerHTML = ''; mini.hidden = !o.grid;
  if (o.grid) for (let i = 0; i < 15; i++) { const c = document.createElement('i'); mini.append(c); setTimeout(() => { if (i < o.grid) c.className = i % 4 === 0 ? 'tm-b' : 'tm-g'; }, 160 + i * 45); }
  t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

// An iOS-style notification when Loom has a question. Tap it to reply; swipe or wait and it tucks away.
let bannerTimer;
function banner(n, from, body) {
  const b = $('banner'); if (!b || !(body || n.ask)) return;
  $('bnBody').textContent = body || n.ask;
  $('bnFrom').textContent = from || n.source || n.cluster || 'your note';
  b.onclick = () => { b.classList.remove('on'); showHome(); replyTo(n.id); };
  b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
  clearTimeout(bannerTimer); bannerTimer = setTimeout(() => b.classList.remove('on'), 7000);
  let y0 = null;
  b.onpointerdown = e => { y0 = e.clientY; };
  b.onpointerup = e => { if (y0 !== null && y0 - e.clientY > 20) { b.classList.remove('on'); b.onclick = null; setTimeout(() => { b.onclick = () => { b.classList.remove('on'); showHome(); replyTo(n.id); }; }, 400); } y0 = null; };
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
// WRITE: the blank canvas. Pencil first; type, dictate and organize too.
// ============================================================

const paper = $('paper'), cvPage = $('cvPage'), cvScroll = $('cvScroll'), textLayer = $('textLayer');
const PAGE_MIN = () => Math.max(innerHeight * 1.2, 900);
cvPage.style.height = PAGE_MIN() + 'px';
let texts = [];        // text boxes on the page: { id, x, y, w, el }
let curTool = 'pen', penColor = 0, markerColor = 5, clearedTexts = null;

const page = new InkSurface(paper, {
  inkColor: () => inkColor(),
  fingerDraw: () => !!settings.fingerDraw,
  scrollable: true,                       // the Pencil writes, a finger scrolls the page
  onChange: () => updateWriteBar(),
  onStart: () => $('writeHint').classList.add('gone'),
  onGrow: y => growPage(y),
  onTextTap: (x, y) => addTextBox(x, y),
  pickTexts: inside => texts.filter(t => inside(t.x + t.w / 2, t.y + t.el.offsetHeight / 2)).map(t => t.id),
  textRect: id => { const t = texts.find(x => x.id === id); return t && { x: t.x, y: t.y, w: t.w, h: t.el.offsetHeight }; },
  moveTexts: (ids, dx, dy) => { for (const t of texts) if (ids.includes(t.id)) { t.x += dx; t.y += dy; placeText(t); } },
});
function fitPaper() { page.resize(); }
function redrawPaper() { page.redraw(); updateWriteBar(); }
document.addEventListener('gesturestart', ev => ev.preventDefault());
document.addEventListener('dblclick', ev => ev.preventDefault(), { passive: false });

// The page grows as you write toward its end, so there is always room below.
function growPage(y) {
  const h = parseFloat(cvPage.style.height);
  if (y > h - 280) cvPage.style.height = Math.round(h + innerHeight * .6) + 'px';
}

// Pen colors and the eraser for any ink surface (kept for other surfaces that reuse it).
function bindPens(box, surface) {
  if (!box) return;
  const sync = () => {
    for (const b of box.querySelectorAll('[data-c]')) b.classList.toggle('on', surface.tool === 'pen' && +b.dataset.c === surface.color);
    box.querySelector('[data-tool="eraser"]')?.classList.toggle('on', surface.tool === 'eraser');
  };
  for (const b of box.querySelectorAll('[data-c]')) b.onclick = () => { surface.tool = 'pen'; surface.color = +b.dataset.c; sync(); };
  const er = box.querySelector('[data-tool="eraser"]');
  if (er) er.onclick = () => { surface.tool = surface.tool === 'eraser' ? 'pen' : 'eraser'; sync(); };
  sync();
}

// ---- text boxes, typed or dictated, anywhere on the page ----
function placeText(t) { t.el.style.left = t.x + 'px'; t.el.style.top = t.y + 'px'; t.el.style.width = t.w + 'px'; }
function addTextBox(x, y, text = '') {
  const w = Math.max(200, Math.min(560, cvPage.clientWidth - x - 28));
  const el = document.createElement('div');
  el.className = 'tbox'; el.contentEditable = 'true'; el.spellcheck = true; el.setAttribute('role', 'textbox'); el.setAttribute('aria-label', 'Typed thought');
  el.textContent = text;
  const t = { id: uid(), x: Math.max(16, x - 6), y: Math.max(16, y - 16), w, el };
  placeText(t); textLayer.append(el); texts.push(t);
  el.addEventListener('input', () => { growPage(t.y + el.offsetHeight); updateWriteBar(); });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('file').click(); } });
  el.addEventListener('blur', () => setTimeout(() => { if (!el.textContent.trim() && document.activeElement !== el && !t.dictating) removeText(t); }, 120));
  setTimeout(() => el.focus({ preventScroll: true }), 30);
  $('writeHint').classList.add('gone'); updateWriteBar();
  return t;
}
function removeText(t) { t.el.remove(); texts = texts.filter(x => x !== t); updateWriteBar(); }
const textContentOf = () => texts.map(t => ({ x: t.x, y: t.y, w: t.w, h: t.el.offsetHeight, text: t.el.innerText.trim() })).filter(t => t.text);

function updateWriteBar() {
  const has = page.hasInk || texts.some(t => t.el.textContent.trim());
  $('file').classList.toggle('dim', !has);
  $('writeHint').classList.toggle('gone', has || texts.length > 0);
}

// ---- the fold toolbar: tap a tool, tap it again to unfold its options ----
const fold = $('fold');
function setTool(t) {
  curTool = t;
  if (t === 'pen') { page.tool = 'pen'; page.color = penColor; }
  else if (t === 'marker') { page.tool = 'pen'; page.color = markerColor; }
  else page.tool = t;
  for (const b of fold.querySelectorAll('.ft[data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
  if (t !== 'lasso') page.clearSelection();
  textLayer.classList.toggle('text-tool', t === 'text');
  for (const sw of fold.querySelectorAll('.sw-c')) sw.classList.toggle('on', +sw.dataset.c === (sw.classList.contains('hl') ? markerColor : penColor));
  fold.querySelector('[data-tool="pen"] .ft-dot').style.background = PEN_DOT[penColor];
  fold.querySelector('[data-tool="marker"] .ft-dot').style.background = PEN_DOT[markerColor];
}
const PEN_DOT = { 0: 'var(--ink)', 1: '#0A84FF', 2: '#FF453A', 5: '#FFD60A', 6: '#7EDC6F' };
function unfold(t) {
  for (const s of fold.querySelectorAll('.ft-sub')) s.classList.toggle('open', s.dataset.for === t && !s.classList.contains('open'));
}
for (const b of fold.querySelectorAll('.ft[data-tool]')) b.onclick = () => {
  const t = b.dataset.tool, hasSub = !!fold.querySelector(`.ft-sub[data-for="${t}"]`);
  if (curTool === t && hasSub) unfold(t);
  else { setTool(t); unfold(null); }
  if (t === 'text' && !texts.length) addTextBox(64, cvScroll.scrollTop + 120);
};
for (const sw of fold.querySelectorAll('.sw-c')) sw.onclick = () => {
  const c = +sw.dataset.c;
  if (sw.classList.contains('hl')) { markerColor = c; setTool('marker'); } else { penColor = c; setTool('pen'); }
  setTimeout(() => unfold(null), 160);
};

// ---- dictation: Claude's dictation where offered, the browser's speech engine, or the keyboard's mic ----
let dictation = null, listening = null;
if (window.claude?.use) window.claude.use('dictation').then(d => { dictation = d; }).catch(() => {});
$('ftMic').onclick = () => {
  if (listening) { listening.stop?.(); return; }
  const active = texts.find(t => t.el === document.activeElement);
  const t = active || addTextBox(64, cvScroll.scrollTop + 120);
  const append = (txt, final) => {
    const base = t.base ?? t.el.textContent;
    t.el.textContent = (base ? base + ' ' : '') + txt;
    if (final) t.base = t.el.textContent; updateWriteBar();
  };
  const stopUI = () => { listening = null; t.dictating = false; $('ftMic').classList.remove('live'); };
  if (dictation) {
    t.dictating = true; $('ftMic').classList.add('live');
    dictation.start().catch(() => { stopUI(); toast('dictation is off · tap the mic on your keyboard instead'); });
    dictation.onPartial?.(({ text }) => append(text, false));
    dictation.onFinal?.(({ text }) => append(text, true));
    dictation.onState?.(({ state }) => { if (state === 'idle') stopUI(); });
    listening = { stop: () => dictation.stop() };
    return;
  }
  const SR = !window.claude && (window.SpeechRecognition || window.webkitSpeechRecognition);
  if (SR) {
    const rec = new SR(); rec.continuous = true; rec.interimResults = true;
    rec.onresult = e => { let fin = '', tmp = ''; for (const r of e.results) (r.isFinal ? (fin += r[0].transcript) : (tmp += r[0].transcript)); t.base = undefined; append((fin + ' ' + tmp).trim(), false); };
    rec.onend = () => { t.base = t.el.textContent; stopUI(); };
    rec.onerror = () => { stopUI(); toast('couldn\'t start dictation · tap the mic on your keyboard'); };
    t.dictating = true; $('ftMic').classList.add('live'); rec.start(); listening = rec; return;
  }
  t.el.focus();
  toast('tap the microphone on your keyboard to dictate');
};

// ---- undo, clear, keep ----
$('undo').onclick = () => {
  if (page.undo()) return;
  if (clearedTexts) { for (const t of clearedTexts) { textLayer.append(t.el); texts.push(t); } clearedTexts = null; updateWriteBar(); }
};
$('clearPage').onclick = () => {
  const had = page.clear();
  if (texts.length) { clearedTexts = texts; for (const t of texts) t.el.remove(); texts = []; }
  if (had || clearedTexts) toast('page cleared · undo brings it back');
  updateWriteBar();
};

let pageKeeping = false;
$('file').onclick = async () => {
  if (pageKeeping) return; pageKeeping = true;
  try { await keepPage(); } finally { pageKeeping = false; }
};
async function keepPage() {
  const tx = textContentOf();
  if (!page.hasInk && !tx.length) return;
  try {
    if (page.hasInk) await addInkNote(page.strokes, tx);
    else await addTextNote(tx.map(t => t.text).join('\n\n'));
  } catch (e) { console.error(e); toast(`couldn't save · ${saveError(e)}`, 5000); return; } // your page stays as it is
  page.take(); page.clearSelection();
  for (const t of texts) t.el.remove(); texts = []; clearedTexts = null;
  cvPage.style.height = PAGE_MIN() + 'px'; cvScroll.scrollTop = 0;
  paper.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
  updateWriteBar(); writeSrcLabel();
}

// ---- what this page is about: a source from your library, or a question you're exploring ----
function writeSrcLabel() {
  const lbl = $('writeSrcText');
  lbl.textContent = settings.source || 'Add what you’re reading';
  $('writeSrc').classList.toggle('set', !!settings.source);
  // replying to one of Loom's questions: keep it in view while you write
  $('replyPin').hidden = !pendingDive;
  if (pendingDive) $('rpText').textContent = pendingDive.text;
  $('write').classList.toggle('replying', !!pendingDive);
}
$('rpX').onclick = () => { pendingDive = null; writeSrcLabel(); };
$('writeSrc').onclick = () => {
  const pop = $('srcPop'); pop.hidden = !pop.hidden;
  if (!pop.hidden) { $('srcPopInput').value = ''; setTimeout(() => $('srcPopInput').focus(), 30); }
};
$('srcPopSet').onclick = async () => {
  const v = $('srcPopInput').value.trim(); if (!v) return;
  await addSource(v); $('srcPop').hidden = true; writeSrcLabel();
};
$('srcPopInput').onkeydown = e => { if (e.key === 'Enter') $('srcPopSet').click(); if (e.key === 'Escape') $('srcPop').hidden = true; };
$('srcPopClear').onclick = async () => { pendingDive = null; await clearSource(); $('srcPop').hidden = true; writeSrcLabel(); };

// Notes carry what you were reading or working on (from the Library), and any deep dive you were exploring.
function noteContext() {
  const c = { source: settings.source || '', sourceId: settings.sourceId || '' };
  if (pendingDive) {
    c.dive = pendingDive.text;
    if (pendingDive.noteId) {
      c.links = [{ id: pendingDive.noteId, reason: 'explores a question you raised' }];
      const p = notes.find(m => m.id === pendingDive.noteId);
      if (p && pendingDive.idx === -3) { c.parent = p.id; c.root = p.root || p.id; } // a reply to Loom folds into the note it answers
    }
  }
  return c;
}
let pendingDive = null; // { noteId, idx, text } while answering a deep dive
function setDive(d) { pendingDive = d; }
async function finishDive(replyId) {
  if (!pendingDive) return;
  const d = pendingDive; pendingDive = null;
  const n = notes.find(m => m.id === d.noteId), q = n?.questions?.[d.idx];
  if (q) { q.done = true; q.doneAt = Date.now(); q.replyId = replyId; await db.putNote(n).catch(() => {}); }
  if (n && d.idx === -3) { n.askReply = replyId; n.askAt = Date.now(); await db.putNote(n).catch(() => {}); }
  if (d.idx === -1) { const g = await db.get('gap').catch(() => null); if (g) await db.set('gap', { ...g, done: true, replyId }).catch(() => {}); }
}

async function addInkNote(strokes, typed = []) {
  const n = normalize(strokes, 12, typed), ctx0 = noteContext();
  const note = {
    id: uid(), created: Date.now(), kind: 'ink', strokes: n.strokes, texts: n.texts, w: n.w, h: n.h,
    rung: 1, due: null, reps: [], todos: [], questions: [],
    status: 'pending', text: '', summary: '', cluster: '', links: [], ...ctx0,
  };
  await db.putNote(note); // throws on failure; the caller keeps the ink
  notes.push(note);
  await finishDive(note.id);
  updateCount(); web.dirty = true; toast(ctx0.dive ? 'sent to Loom' : 'kept'); refreshHome();
  processQueue();
}

async function addTextNote(text) {
  const lines = textLines(text).slice(0, 14);
  const note = {
    id: uid(), created: Date.now(), kind: 'text', strokes: [], w: 344, h: lines.length * 24 + 24,
    rung: 1, due: null, reps: [], todos: [], questions: [],
    status: 'pending', text, summary: '', cluster: '', links: [], ...noteContext(),
  };
  await db.putNote(note); // throws on failure; the caller keeps the text
  const replying = !!pendingDive;
  notes.push(note);
  await finishDive(note.id);
  refreshHome();
  updateCount();
  web.dirty = true;
  toast(replying ? 'sent to Loom' : 'kept');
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
// Notes sorted before Loom asked questions get one, a few at a time, newest first.
let backfilling = false;
async function backfillAsks() {
  if (backfilling || processing || !(settings.apiKey || await claudeSampler())) return;
  const todo = notes.filter(n => n.status === 'done' && n.ask === undefined && !n.root && !looksLikeList(n.text) && (n.text || '').trim()).sort((a, b) => b.created - a.created).slice(0, 3);
  if (!todo.length) return;
  backfilling = true;
  try {
    for (const n of todo) {
      const related = (n.links || []).map(l => notes.find(m => m.id === l.id)).filter(Boolean).slice(0, 3);
      const ask = await askAbout(settings.apiKey, n, related);
      n.ask = ask; n.askedAt = ask ? Date.now() : null;
      await db.putNote(n);
      refreshHome();
    }
  } catch (e) { console.warn('backfill', e); }
  backfilling = false;
}

// ---- keeping Loom calm: no repeats, no endless follow-ups, no questions about lists ----
const STOP = new Set(['the', 'and', 'for', 'with', 'about', 'what', 'how', 'this', 'that', 'you', 'are', 'was', 'can', 'its', 'from', 'into', 'more', 'some', 'does', 'why']);
const wordSet = s => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(w => w.length > 4 ? w.replace(/s$/, '') : w));
function similar(a, b) {
  const A = wordSet(a), B = wordSet(b); if (!A.size || !B.size) return false;
  let k = 0; for (const w of A) if (B.has(w)) k++;
  return k / Math.min(A.size, B.size) >= .6;
}
// New to-dos and questions, minus any you already have open, and minus Loom's own question repeated back.
function freshItems(note) {
  return (list, field) => {
    const open = notes.filter(m => m !== note).flatMap(m => (m[field] || []).filter(x => !x.done).map(x => x.text));
    const kept = [];
    for (const t of list) if (!open.some(o => similar(o, t)) && !kept.some(o => similar(o, t)) && !(note.dive && similar(note.dive, t))) kept.push(t);
    return kept;
  };
}
// Loom stops following up after three replies in a row, or sooner when you sound done.
const MAX_REPLIES = 3;
function restThread(note) {
  const depth = note.root ? notes.filter(m => m.root === note.root).length : 1;
  const text = (note.text || '').trim(), n = text.split(/\s+/).filter(Boolean).length;
  return depth >= MAX_REPLIES || n < 8 || /\b(bro|stop|enough|never end|i don'?t know|idk|not sure|where (do|should|would) i (look|start))\b/i.test(text);
}
function looksLikeList(text) {
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length < 5) return false;
  const short = lines.filter(l => /^[-•*\d]/.test(l) || l.split(/\s+/).length <= 5).length;
  return short / lines.length >= .7;
}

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
        const out = await fileNote(settings.apiKey, note, others, getGoals().filter(g => !g.done));
        const rootNote = note.root && notes.find(m => m.id === note.root), fresh = freshItems(note);
        Object.assign(note, { text: out.text, summary: out.summary, cluster: rootNote?.cluster || out.cluster, links: out.links, status: 'done',
          todos: fresh(out.todos, 'todos').map(t => ({ text: t, done: false })),
          questions: fresh(out.questions || [], 'questions').map(t => ({ text: t, done: false })) });
        if ((note.dive && restThread(note)) || looksLikeList(note.text)) out.ask = '';
        if (!note.typeSet) { note.due = null; applyType(note, out.type); }
        if (out.sourceTitle && note.sourceId) nameSourceFromNote(note.sourceId, out.sourceTitle).catch(() => {});
        note.goalIds = [...new Set([...(note.goalIds || []), ...out.goalIds])];
        // Never more than a few questions waiting: past that, Loom keeps quiet until you've answered some.
        const waiting = notes.filter(m => m !== note && m.status === 'done' && m.ask && !m.askReply && !m.askSkipped && Date.now() - (m.askedAt || m.created) < 3 * DAY).length;
        if (!note.dive && waiting >= 3) out.ask = '';
        note.ask = out.ask; note.askedAt = out.ask ? Date.now() : null; note.highlights = out.highlights;
        note.help = out.help || []; note.helpAt = note.help.length ? Date.now() : null;
        // A reply that ends the thread: keep where you landed, in your words, on the note it answers.
        if (note.dive && !out.ask && rootNote) {
          const stuck = note.help.length || /\b(i don'?t know|idk|not sure|no idea|where (do|should|would) i (look|start))\b/i.test(note.text || '');
          const landed = out.landed || (stuck ? '' : (note.text || '').split(/(?<=[.!?])\s+|\n+/).map(x => x.trim()).filter(x => x.split(/\s+/).length >= 4)[0] || '');
          if (landed) { rootNote.landed = landed; rootNote.landedAt = Date.now(); await db.putNote(rootNote).catch(() => {}); }
        }
        // Focus goals are paused: marked goals are no longer pinned from notes.
        placeNear(note);
        await db.putNote(note);
        web.dirty = true; web.heat(0.6); refreshHome();
        // A toast that shows its work: the little grid fills as it appears.
        const said = [];
        if (out.links.length) said.push(`${out.links.length} connection${out.links.length > 1 ? 's' : ''}`);
        if (out.questions?.length) said.push(`${out.questions.length} question${out.questions.length > 1 ? 's' : ''} added`);
        if (out.todos?.length) said.push(`${out.todos.length} to do`);
        if (out.ask) said.push('Loom has a question for you');
        if (!out.ask && note.help.length) banner(note, `Sorted into ${note.cluster}`, `A few places to start: ${note.help[0]}${note.help.length > 1 ? ` (+${note.help.length - 1} more)` : ''}`);
        else if (!out.ask) toast({ title: `Sorted into ${note.cluster}`, sub: note.dive ? (rootNote?.landed ? 'Saved where you landed' : 'Loom will leave this thread here') : said.join(' · ') || (note.type === 'remember' ? 'first review tomorrow' : 'filed'), grid: Math.min(15, 6 + out.links.length * 3 + (out.questions?.length || 0) * 2 + (out.ask ? 2 : 0)) }, 3600);
        if (out.ask) banner(note, `Sorted into ${out.cluster}${out.links.length ? ` · ${out.links.length} connection${out.links.length > 1 ? 's' : ''}` : ''}`);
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
  } finally { processing = false; setTimeout(backfillAsks, 800); }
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
  sprites: new Map(), edges: [], nodes: [], spriteTheme: null,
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
  web.nodes = notes.filter(n => !n.root); // replies to Loom sit inside their note, not on the map
  const byId = new Map(notes.map(n => [n.id, n]));
  const seen = new Set();
  web.edges = [];
  for (const n of notes) for (const l of n.links || []) {
    const m = byId.get(l.id); if (!m || n.root || m.root) continue;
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
  const notes = web.nodes;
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
  const notes = web.nodes, N = notes.length; if (!N) return;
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
  const notes = web.nodes;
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
  const notes = web.nodes;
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
  const notes = web.nodes;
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
function showWrite() {
  closeSheets(); showView('write'); $('srcPop').hidden = true;
  requestAnimationFrame(() => page.resize());
  writeSrcLabel(); setTool(curTool); updateWriteBar();
  // No Pencil on this device yet (a laptop): start with a text box ready to type into.
  if (!page.penSeen && matchMedia('(hover: hover) and (pointer: fine)').matches && !texts.length && !page.hasInk) { setTool('text'); addTextBox(64, pendingDive ? 70 + $('replyPin').offsetHeight + 40 : 110); }
}
$('toWeb').onclick = showHome;
$('toWrite').onclick = showHome;

$('search').addEventListener('input', e => { web.query = e.target.value.trim().toLowerCase(); web.selected = null; web.kick(); });
$('search').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const n = web.nodes.find(matches); if (n && web.query) { focusNote(n); e.target.blur(); }
});

// ---------- thought detail ----------

function openSheet(n) {
  if (n.root) n = notes.find(m => m.id === n.root) || n; // a reply opens the note it answers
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
  const chain = notes.filter(m => m.root === n.id).sort((a, b) => a.created - b.created);
  if (n.ask && chain.length) {
    const h = document.createElement('h3'); h.textContent = 'Conversation with Loom'; box.append(h);
    const line = (who, text) => { const p = document.createElement('p'); p.className = 'convo-line'; const b = document.createElement('b'); b.textContent = who + ' '; p.append(b, document.createTextNode(text)); box.append(p); };
    line('Loom:', n.ask);
    for (const r of chain) { line('You:', (r.text || 'A handwritten reply').trim()); if (r.ask) line('Loom:', r.ask); }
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
    const gone = new Set([n.id, ...notes.filter(m => m.root === n.id).map(m => m.id)]); // its replies go with it
    notes = notes.filter(m => !gone.has(m.id));
    notes.forEach(m => { m.links = (m.links || []).filter(l => !gone.has(l.id)); });
    for (const id of gone) await db.deleteNote(id);
    await db.putNotes(notes.map(({ vx, vy, ...m }) => m));
    web.sprites.delete(n.id); web.selected = null; web.dirty = true; updateCount();
    closeSheets(); web.heat(0.4);
  };
  $('sheet').classList.remove('hidden');
}

function closeSheets() {
  $('sheet').classList.add('hidden');
  $('agendaSheet')?.classList.add('hidden');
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
    n.kind ||= 'ink'; n.reps ||= []; n.todos ||= []; n.questions ||= [];
    if (n.status === 'done') { n.rung ||= 1; n.due ||= n.created + DAY; }
  }
  // Older replies to Loom predate folding: thread them under the note they answer, and rest long or list threads.
  {
    const byId = new Map(notes.map(n => [n.id, n])), fixed = new Set();
    for (const n of notes) { const r = n.askReply && byId.get(n.askReply); if (r && !r.parent) { r.parent = n.id; fixed.add(r); } }
    const rootOf = n => { let x = n, guard = 0; while (x.parent && byId.get(x.parent) && guard++ < 50) x = byId.get(x.parent); return x; };
    for (const n of notes) if (n.parent && !n.root) { const r = rootOf(n); if (r !== n) { n.root = r.id; if (r.cluster) n.cluster = r.cluster; fixed.add(n); } }
    for (const n of notes) {
      const openAsk = n.status === 'done' && n.ask && !n.askReply && !n.askSkipped;
      if (openAsk && ((n.root && notes.filter(m => m.root === n.root).length >= MAX_REPLIES) || (!n.root && looksLikeList(n.text)))) { n.askSkipped = Date.now(); fixed.add(n); }
    }
    if (fixed.size) db.putNotes([...fixed]).catch(e => console.warn('Could not thread older replies', e));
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
    addInkNote,
    saveError,
    InkSurface, bindPens,
    inkColor: () => inkColor(),
    setDive,
    currentDive: () => pendingDive,
    openWriteText: text => { showWrite(); addTextBox(64, 110, text); },
    openWriteWith: strokes => { showWrite(); page.load(strokes); },
    applyType,
    showHome, showWrite, showWeb,
    openSheet,
    openSettings: () => $('menu').onclick(),
    toast,
  });
  retheme(); // paper, ink and cards follow the Appearance setting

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
      else if (key === 'gap' || key === 'hard' || key === 'library' || key === 'goals') refreshPanels();
    },
  });
  if (engine === 'key') processQueue();
  setTimeout(backfillAsks, 2500);
  if (!window.claude && 'serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
