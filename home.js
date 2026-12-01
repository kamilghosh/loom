// Home: the glass landing page (year grid, threads in development, quick thought,
// a gap in your thinking, today's hard thing) and the reps session.
import { RUNGS, repQuestion, repReflect, findGap } from './ai.js';
import { renderNote } from './ink.js';

const $ = id => document.getElementById(id);
const DAY = 864e5;
const AREA_RGB = ['48,209,88', '94,92,230', '255,159,10', '64,200,224', '255,55,95', '191,90,242', '172,142,104', '255,214,10', '0,199,190', '255,105,180', '130,150,190', '255,120,60'];
const INTERVALS = [1, 3, 7, 16, 35]; // days until the next rep, by rung reached
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

let ctx;              // functions and state handed over by app.js
let view = 'month';   // 'year' | 'month' (remembered)
let focusArea = null; // area name the grid is filtered to
let wallImg = null;   // uploaded wallpaper (Image)

const ASK_TTL = 7 * 864e5; // an unanswered question quietly retires after a week
const askOpen = n => n.status === 'done' && !!n.ask && !n.askReply && !n.askSkipped && Date.now() - (n.askedAt || n.created) < ASK_TTL;
const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const todayKey = () => dayKey(Date.now());
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// ---------- areas & colors ----------
function areaOrder() {
  const seen = [];
  for (const n of ctx.notes()) if (n.cluster && !seen.includes(n.cluster)) seen.push(n.cluster);
  return seen;
}
export function areaRGB(name) {
  const i = areaOrder().indexOf(name);
  return i < 0 ? '142,142,147' : AREA_RGB[i % AREA_RGB.length];
}

// ---------- appearance & wallpaper ----------
function isDarkHome() {
  const a = ctx.settings().appearance || 'auto';
  return a === 'auto' ? ctx.isDark() : a === 'dark';
}

function paintWall() {
  const cv = $('wall'), box = $('home');
  const W = box.clientWidth, H = box.clientHeight, d = devicePixelRatio || 1;
  cv.width = W * d; cv.height = H * d;
  const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0);
  let q = 7; const R = () => { q = (q * 16807) % 2147483647; return (q - 1) / 2147483646; };
  const dk = isDarkHome(), kind = ctx.settings().wallpaper || 'bloom';
  if (kind === 'image' && wallImg) {
    const k = Math.max(W / wallImg.width, H / wallImg.height);
    c.drawImage(wallImg, (W - wallImg.width * k) / 2, (H - wallImg.height * k) / 2, wallImg.width * k, wallImg.height * k);
  } else if (kind === 'garden') {
    c.fillStyle = '#2f8a43'; c.fillRect(0, 0, W, H);
    c.strokeStyle = '#f3eee0'; c.lineCap = 'round';
    for (let k = -2; k < 12; k++) {
      c.lineWidth = 8 + R() * 5; c.setLineDash([26 + R() * 16, 12 + R() * 10]); c.beginPath();
      for (let x = -20; x <= W + 20; x += 14) { const y = k * H / 8 + Math.sin(x / 110 + k) * 46 + x * .3; x === -20 ? c.moveTo(x, y) : c.lineTo(x, y); }
      c.stroke();
    }
    c.setLineDash([]);
    [['#D85A30', .1, .1], ['#7F77DD', .05, .3], ['#EF9F27', .18, .4], ['#D85A30', .9, .85], ['#7F77DD', .82, .95], ['#EF9F27', .95, .7]].forEach(([col, fx, fy]) => {
      c.fillStyle = col;
      for (let i = 0; i < 320; i++) { const a = R() * 6.283, rr = Math.pow(R(), .6) * 90; c.beginPath(); c.arc(fx * W + Math.cos(a) * rr, fy * H + Math.sin(a) * rr * .8, 1.5 + R() * 4.5, 0, 6.283); c.fill(); }
    });
  } else if (kind === 'paper') {
    c.fillStyle = dk ? '#1c1b19' : '#ece5d6'; c.fillRect(0, 0, W, H);
    c.strokeStyle = dk ? 'rgba(236,229,214,.12)' : 'rgba(40,38,34,.16)'; c.lineWidth = 1.2;
    for (let i = 0; i < 18; i++) { c.beginPath(); let x = R() * W, y = R() * H; c.moveTo(x, y); for (let j = 0; j < 34; j++) { x += (R() - .5) * 34; y += (R() - .5) * 34; c.lineTo(x, y); } c.stroke(); }
  } else if (kind === 'night') {
    c.fillStyle = '#121726'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 380; i++) { c.fillStyle = `rgba(240,236,225,${.15 + R() * .6})`; c.beginPath(); c.arc(R() * W, R() * H, R() * 1.3, 0, 6.283); c.fill(); }
  } else if (kind === 'plain') {
    // Warm paper with a soft window light from the top left and a fine grain.
    c.fillStyle = dk ? '#171614' : '#efe9de'; c.fillRect(0, 0, W, H);
    const light = c.createRadialGradient(W * .15, -H * .1, 0, W * .15, -H * .1, Math.max(W, H) * 1.1);
    light.addColorStop(0, dk ? 'rgba(255,240,215,.07)' : 'rgba(255,253,247,.9)'); light.addColorStop(1, 'rgba(255,253,247,0)');
    c.fillStyle = light; c.fillRect(0, 0, W, H);
    for (let i = 0; i < W * H / 90; i++) { c.fillStyle = dk ? `rgba(255,255,255,${R() * .035})` : `rgba(90,70,40,${R() * .04})`; c.fillRect(R() * W, R() * H, 1, 1); }
  } else { // bloom
    c.fillStyle = dk ? '#0b0d1a' : '#eef0f7'; c.fillRect(0, 0, W, H);
    const blobs = dk
      ? [['58,42,168', .15, .15, .6], ['194,65,12', .9, .2, .55], ['14,116,144', .75, .85, .6], ['157,23,77', .15, .9, .5]]
      : [['159,179,255', .15, .15, .6], ['255,179,138', .9, .2, .55], ['143,227,240', .75, .85, .6], ['249,168,212', .15, .9, .5]];
    for (const [rgb, x, y, r] of blobs) {
      const rad = r * Math.max(W, H), g = c.createRadialGradient(x * W, y * H, 0, x * W, y * H, rad);
      g.addColorStop(0, `rgba(${rgb},.95)`); g.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    }
  }
  const lightWall = (kind === 'paper' || kind === 'bloom' || kind === 'plain') && !dk;
  $('home').classList.toggle('dk', dk);
  $('home').classList.toggle('lt', !dk);
  document.body.classList.toggle('dk', dk);
  document.body.classList.toggle('lt', !dk);
  $('home').classList.toggle('wall-light', lightWall);
}

async function loadWallImage() {
  const data = await ctx.db.get('wallpaper').catch(() => null);
  if (!data) return;
  await new Promise(res => { const im = new Image(); im.onload = () => { wallImg = im; res(); }; im.onerror = res; im.src = data; });
}

async function setWallFromFile(file) {
  // Downscale so it fits comfortably in storage (and in an account document).
  const url = URL.createObjectURL(file);
  const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const k = Math.min(1, 1600 / Math.max(im.width, im.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
  cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
  let data = cv.toDataURL('image/jpeg', .72);
  if (data.length > 240000) data = cv.toDataURL('image/jpeg', .5);
  URL.revokeObjectURL(url);
  await ctx.db.set('wallpaper', data);
  wallImg = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.src = data; });
  await ctx.saveSettings({ wallpaper: 'image' });
  paintWall(); syncSettingsUI();
}

// ---------- day stats ----------
const isSketch = n => n.kind !== 'text' && /^\s*\[/.test(n.text || '');
function dayStats() {
  const map = new Map();
  const get = t => { const k = dayKey(t); let s = map.get(k); if (!s) map.set(k, s = { notes: 0, reps: 0, score: 0, areas: {}, list: [], knot: false, sketch: false }); return s; };
  for (const n of ctx.notes()) {
    if (n.root) { const t = get(n.created); t.reps++; t.score += .8; continue; } // a reply to Loom counts toward its note, not as a new one
    const s = get(n.created), w = 1 + Math.min(2, (n.text || '').length / 400);
    s.notes++; s.score += w; s.list.push(n);
    if (n.cluster) s.areas[n.cluster] = (s.areas[n.cluster] || 0) + w;
    if ((n.rung || 0) >= 4) s.knot = true;
    if (isSketch(n)) s.sketch = true;
    for (const r of n.reps || []) {
      const t = get(r.at), rw = .8 + Math.min(1.5, (r.a || '').length / 300);
      t.reps++; t.score += rw; if (n.cluster) t.areas[n.cluster] = (t.areas[n.cluster] || 0) + rw;
    }
  }
  for (const s of map.values()) {
    s.top = Object.entries(s.areas).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    s.lv = s.score >= 6 ? 4 : s.score >= 3.5 ? 3 : s.score >= 1.8 ? 2 : 1;
    s.list.sort((a, b) => a.created - b.created);
  }
  return map;
}

function dayCaption(t, s) {
  const d = new Date(t), label = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  if (!s) return t > Date.now() ? `${label} · ahead` : `${label} · nothing kept`;
  const parts = [];
  if (s.notes) parts.push(`${s.notes} thought${s.notes > 1 ? 's' : ''}`);
  if (s.reps) parts.push(`${s.reps} rep${s.reps > 1 ? 's' : ''}`);
  const areas = Object.keys(s.areas).join(', ');
  return `${label} · ${areas || 'unsorted'} · ${parts.join(', ')}${s.notes ? ' · tap to open' : ''}`;
}

const shown = s => s && (focusGoalId() ? s.list.some(n => (n.goalIds || []).includes(ctx.settings().focusGoal)) : (!focusArea || s.areas[focusArea]));
// Calendar style: a glowing blue wall with a black grid (default), or plain glass.
const blueCal = () => false;
const inkRGB = () => isDarkHome() ? '245,245,247' : '29,29,31';

function sizeCanvas(cv, W, H) {
  const d = devicePixelRatio || 1;
  cv.width = Math.round(W * d); cv.height = Math.round(H * d);
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return x;
}

// Year: a clean grid of days, colored by the area you thought about most, deeper with more thinking.
function drawYear(cv, stats) {
  const year = new Date().getFullYear(), jan1 = new Date(year, 0, 1), off = jan1.getDay();
  const W = Math.max(300, cv.parentElement.clientWidth), top = 18, cols = 53, gap = W > 700 ? 3 : 2;
  const cell = (W - gap * (cols - 1)) / cols, H = top + cell * 7 + gap * 6 + 2;
  const x = sizeCanvas(cv, W, H), today = startOfDay(Date.now()), ink = inkRGB(), dk = isDarkHome();
  x.font = '11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif'; x.fillStyle = `rgba(${ink},.5)`;
  for (let m = 0; m < 12; m++) {
    const idx = Math.round((new Date(year, m, 1) - jan1) / DAY) + off;
    x.fillText(MONTHS[m], Math.floor(idx / 7) * (cell + gap), 11);
  }
  const empty = dk ? 'rgba(255,255,255,.07)' : 'rgba(90,70,40,.075)';
  const cells = [];
  for (let t = jan1.getTime(), i = 0; new Date(t).getFullYear() === year; t = startOfDay(t + DAY * 1.5), i++) {
    const idx = i + off, X = Math.floor(idx / 7) * (cell + gap), Y = top + (idx % 7) * (cell + gap), s = stats.get(dayKey(t));
    cells.push({ X, Y, w: cell, h: cell, t, s });
    const r = Math.max(2, cell / 4);
    x.beginPath(); x.roundRect(X, Y, cell, cell, r);
    if (t > today) { x.fillStyle = dk ? 'rgba(255,255,255,.025)' : 'rgba(90,70,40,.03)'; x.fill(); continue; }
    if (shown(s)) { const fg = goals.find(g => g.id === focusGoalId()), area = focusArea || s.top; x.fillStyle = `rgba(${fg ? goalColor(fg) : area ? areaRGB(area) : '142,142,147'},${.34 + s.lv * .165})`; }
    else x.fillStyle = empty;
    x.fill();
    if (t === today) { x.strokeStyle = '#0A84FF'; x.lineWidth = 2; x.beginPath(); x.roundRect(X - 1, Y - 1, cell + 2, cell + 2, r + 1); x.stroke(); }
  }
  return cells;
}

// Month: an ink calendar. Each day shows a miniature of what you wrote or drew, in your own hand.
const miniCache = new Map();
function miniInk(n, w, h) {
  const key = `${n.id}|${Math.round(w)}|${Math.round(h)}|${inkRGB()}`;
  let c = miniCache.get(key);
  if (!c) { const d = devicePixelRatio || 1; c = renderNote(n, { maxW: w * d, maxH: h * d, color: `rgb(${inkRGB()})` }); miniCache.set(key, c); }
  return c;
}

function drawInkMonth(cv, stats) {
  const now = new Date(), first = new Date(now.getFullYear(), now.getMonth(), 1), lead = first.getDay();
  const nDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), rows = Math.ceil((lead + nDays) / 7);
  const W = Math.max(300, cv.parentElement.clientWidth), gap = 6, head = 18, cw = (W - gap * 6) / 7;
  const ch = Math.max(64, Math.min(110, cw * .78)), H = head + rows * (ch + gap);
  const x = sizeCanvas(cv, W, H), today = startOfDay(Date.now()), ink = inkRGB(), dk = isDarkHome();
  const blue = blueCal();
  x.font = '11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif'; x.textAlign = 'center';
  x.fillStyle = blue ? 'rgba(225,232,255,.75)' : `rgba(${ink},.45)`;
  ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach((d, i) => x.fillText(d, i * (cw + gap) + cw / 2, 11));
  x.textAlign = 'left';
  const cells = [];
  for (let d = 1; d <= nDays; d++) {
    const t = new Date(now.getFullYear(), now.getMonth(), d).getTime(), idx = lead + d - 1;
    const X = (idx % 7) * (cw + gap), Y = head + Math.floor(idx / 7) * (ch + gap), s = stats.get(dayKey(t));
    cells.push({ X, Y, w: cw, h: ch, t, s });
    if (blue) {
      x.strokeStyle = 'rgba(2,4,20,.62)'; x.lineWidth = 1.4;
      x.beginPath(); x.rect(X - gap / 2, Y - gap / 2, cw + gap, ch + gap); x.stroke();
      if (t === today) { x.strokeStyle = '#ffffff'; x.lineWidth = 1.5; x.beginPath(); x.rect(X + 1, Y + 1, cw - 2, ch - 2); x.stroke(); }
    } else {
      x.fillStyle = dk ? 'rgba(118,118,128,.18)' : 'rgba(255,255,255,.55)';
      x.beginPath(); x.roundRect(X, Y, cw, ch, 10); x.fill();
      if (t === today) { x.strokeStyle = '#0A84FF'; x.lineWidth = 1.5; x.stroke(); }
    }
    x.fillStyle = `rgba(${ink},${t > today ? .3 : .6})`; x.font = '11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    x.fillText(String(d), X + 7, Y + 15);
    if (!shown(s)) continue;
    const fgid = focusGoalId(), list = fgid ? s.list.filter(n => (n.goalIds || []).includes(fgid)) : focusArea ? s.list.filter(n => n.cluster === focusArea) : s.list, n = list[0];
    if (!n) continue;
    const area = n.cluster || s.top;
    x.fillStyle = `rgb(${area ? areaRGB(area) : '142,142,147'})`;
    x.beginPath(); x.arc(X + cw - 10, Y + 11, 3.5, 0, 6.283); x.fill();
    const bx = X + 6, by = Y + 22, bw = cw - 12, bh = ch - 28;
    x.save(); x.beginPath(); x.rect(bx, by, bw, bh); x.clip();
    if (n.kind !== 'text' && n.strokes?.length) {
      const mc = miniInk(n, bw, bh), d = devicePixelRatio || 1, iw = mc.width / d, ih = mc.height / d;
      x.drawImage(mc, bx + (bw - iw) / 2, by + (bh - ih) / 2, iw, ih);
    } else {
      x.fillStyle = `rgba(${ink},.85)`; x.font = '10.5px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
      const words = (n.text || '').replace(/\s+/g, ' ').split(' '); let line = '', yy = by + 10;
      for (const w of words) {
        const tt = line ? line + ' ' + w : w;
        if (x.measureText(tt).width > bw && line) { x.fillText(line, bx, yy); yy += 13; line = w; if (yy > by + bh) break; } else line = tt;
      }
      if (yy <= by + bh) x.fillText(line, bx, yy);
    }
    x.restore();
    if (list.length > 1) { x.fillStyle = `rgba(${ink},.5)`; x.font = '10px -apple-system, BlinkMacSystemFont, system-ui, sans-serif'; x.textAlign = 'right'; x.fillText(`+${list.length - 1}`, X + cw - 6, Y + ch - 5); x.textAlign = 'left'; }
  }
  return cells;
}

let gridCells = [];
function renderGrid() {
  const box = $('hGrid');
  let cv = box.querySelector('canvas');
  if (!cv) {
    box.innerHTML = ''; cv = el('canvas', 'cal-canvas'); box.append(cv);
    const at = e => { const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top; return gridCells.find(c => px >= c.X && px < c.X + c.w && py >= c.Y && py < c.Y + c.h); };
    cv.addEventListener('pointermove', e => { const c = at(e); if (c) $('hHover').textContent = dayCaption(c.t, c.s); });
    cv.addEventListener('click', e => {
      const c = at(e); if (!c) return;
      $('hHover').textContent = dayCaption(c.t, c.s);
      const fgid = focusGoalId();
      const list = c.s ? (fgid ? c.s.list.filter(n => (n.goalIds || []).includes(fgid)) : focusArea ? c.s.list.filter(n => n.cluster === focusArea) : c.s.list) : [];
      if (list.length) ctx.openSheet(list[0]);
    });
  }
  const stats = dayStats(), now = new Date(), year = now.getFullYear();
  gridCells = view === 'year' ? drawYear(cv, stats) : drawInkMonth(cv, stats);
  let count = 0; for (const [, s] of stats) if (s.notes || s.reps) count++;
  $('yrLabel').textContent = view === 'year' ? String(year) : `${MONTHS[now.getMonth()]} ${year}`;
  $('dayCount').textContent = count ? `· ${count} day${count > 1 ? 's' : ''} of real thinking` : '';
  // The legend doubles as a filter: tap an area to see only its days.
  $('hLegend').innerHTML = '';
  for (const a of areaOrder()) {
    const b = el('button', 'lg' + (focusArea === a ? ' on' : '')); const dot = el('i'); dot.style.background = `rgb(${areaRGB(a)})`;
    b.append(dot, document.createTextNode(a));
    b.onclick = () => { focusArea = focusArea === a ? null : a; renderGrid(); };
    $('hLegend').append(b);
  }
  for (const b of document.querySelectorAll('#hSeg span')) b.classList.toggle('on', b.dataset.v === view);
}

function when(t) {
  const days = Math.round((startOfDay(t) - startOfDay(Date.now())) / DAY);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

// ---------- reps ----------
const isRemember = n => n.status === 'done' && (n.type || 'remember') === 'remember';
const due = () => ctx.notes().filter(n => isRemember(n) && (n.due || Infinity) <= Date.now()).sort((a, b) => a.due - b.due);

let session = null;
function startReps() {
  let queue = due();
  if (!queue.length) queue = ctx.notes().filter(isRemember).sort((a, b) => (a.due || 0) - (b.due || 0)).slice(0, 5);
  if (!queue.length) { ctx.toast('nothing to practise yet · notes from what you read or watch become reps'); return; }
  session = { queue: queue.slice(0, 10), i: 0, done: 0 };
  $('repSheet').hidden = false;
  showRep();
}

function closeReps() {
  session?.ctl?.abort?.();
  session = null; $('repSheet').hidden = true; refresh();
}

function related(n) {
  const ids = new Set((n.links || []).map(l => l.id));
  return ctx.notes().filter(m => m !== n && m.status === 'done' && (ids.has(m.id) || (m.links || []).some(l => l.id === n.id))).slice(0, 3);
}

async function showRep() {
  const s = session; if (!s) return;
  const n = s.queue[s.i];
  const body = $('repBody'); body.innerHTML = '';
  if (!n) {
    body.append(el('p', 'rep-kicker s2', 'Session done'));
    body.append(el('h2', 'rep-q', s.done ? `${s.done} rep${s.done > 1 ? 's' : ''} in. Today's square just got brighter.` : 'Nothing answered this time. They will wait for you.'));
    const b = el('button', 'btn-blue', 'Back to today'); b.onclick = closeReps; body.append(b);
    $('repProgress').textContent = '';
    return;
  }
  const dots = $('repProgress'); dots.innerHTML = ''; dots.className = 'rep-dots';
  s.queue.forEach((_, k) => dots.append(el('i', k < s.i ? 'done' : k === s.i ? 'on' : '')));
  dots.setAttribute('aria-label', `Rep ${s.i + 1} of ${s.queue.length}`);
  const rung = n.rung || 1, rgb = areaRGB(n.cluster);
  const kick = el('p', 'rep-kicker');
  const chip = el('span', 'rep-chip', `${RUNGS[rung - 1]} · ${n.cluster || 'Unsorted'}`); chip.style.color = `rgb(${rgb})`; chip.style.background = `rgba(${rgb},.16)`;
  kick.append(chip);
  if (n.source) kick.append(el('span', 's2', `  ${n.source}`));
  body.append(kick);
  const q = el('h2', 'rep-q', 'Thinking of a question…'); q.classList.add('loading'); body.append(q);

  const ans = el('textarea', 'rep-a'); ans.placeholder = 'Answer from memory, in your own words. Pencil works here too.'; ans.rows = 5; ans.id = 'repAnswer';
  const err = el('p', 'rep-err');
  const row = el('div', 'rep-actions');
  const skip = el('button', 'btn-quiet', 'Skip');
  const done = el('button', 'btn-blue', 'Done');
  row.append(skip, done);
  body.append(ans, err, row);
  skip.onclick = () => { s.i++; showRep(); };

  let question = '';
  try {
    question = await repQuestion(ctx.apiKey(), n, related(n));
    if (session !== s) return;
    q.textContent = question || 'What do you remember about this, without looking?';
  } catch (e) {
    if (session !== s) return;
    q.textContent = repErrorCopy(e);
    q.classList.remove('loading');
    done.hidden = true; ans.hidden = true;
    return;
  }
  q.classList.remove('loading');
  ans.focus({ preventScroll: true });
  ans.oninput = () => { err.textContent = ''; };
  done.onclick = () => {
    if (!ans.value.trim()) { err.textContent = 'Write an answer first, even a rough one.'; return; }
    reflect(n, question || q.textContent, ans.value.trim());
  };
}

function repErrorCopy(e) {
  if (e?.code === 'not_granted') return 'Loom needs your OK to use Claude for questions. Allow it, then try again.';
  if (e?.code === 'rate_limited') return 'Claude is busy right now. Try your reps again in a little while.';
  if (e?.code === 'no_key') return 'Add an API key in settings to get questions.';
  return `Couldn't get a question: ${e?.message || 'unknown error'}`;
}

async function reflect(n, question, answer) {
  const s = session; if (!s) return;
  const body = $('repBody'); body.innerHTML = '';
  const rung = n.rung || 1;
  body.append(el('p', 'rep-kicker s2', `${RUNGS[rung - 1]} · ${n.cluster || 'Unsorted'}`));
  body.append(el('h2', 'rep-q small', question));
  const yours = el('div', 'rep-block');
  yours.append(el('p', 'rep-label s2', 'Your answer'), el('p', 'rep-text', answer));
  body.append(yours);

  const then = el('div', 'rep-block');
  then.append(el('p', 'rep-label s2', `What you wrote on ${new Date(n.created).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`));
  if (n.text) then.append(el('p', 'rep-text', n.text));
  if (n.kind !== 'text') {
    const cv = renderNote(n, { maxW: 900, maxH: 360, color: getComputedStyle($('home')).getPropertyValue('--g-ink').trim() || '#f5f5f7' });
    cv.className = 'rep-ink'; cv.hidden = !!n.text;
    if (n.text) {
      const t = el('button', 'link-btn', 'Show handwriting');
      t.onclick = () => { cv.hidden = !cv.hidden; t.textContent = cv.hidden ? 'Show handwriting' : 'Hide handwriting'; };
      then.append(t);
    }
    then.append(cv);
  }
  body.append(then);

  const push = el('div', 'rep-block');
  push.append(el('p', 'rep-label s2', 'Push further'));
  const gapsBox = el('div'); gapsBox.append(el('p', 'rep-text loading', 'Looking for gaps…'));
  push.append(gapsBox); body.append(push);

  const how = el('p', 'rep-label s2', 'How did that feel?');
  const rate = el('div', 'rep-rate');
  const opts = [['struggled', 'Struggled', 'again tomorrow'], ['solid', 'Solid', 'next rung'], ['easy', 'Easy', 'next rung, later']];
  let gaps = [];
  for (const [k, label, sub] of opts) {
    const b = el('button', 'rate-btn'); b.append(el('span', null, label), el('small', 's2', sub));
    b.onclick = async () => {
      applyRating(n, k, { q: question, a: answer, gaps });
      try { await ctx.db.putNote(n); } catch (e) { console.error(e); ctx.toast(`couldn't save that rep · ${ctx.saveError(e)}`); }
      s.done++; s.i++; showRep();
    };
    rate.append(b);
  }
  body.append(how, rate);

  try {
    gaps = await repReflect(ctx.apiKey(), n, question, answer);
    if (session !== s) return;
    gapsBox.innerHTML = '';
    if (!gaps.length) gapsBox.append(el('p', 'rep-text', 'No obvious gaps this time.'));
    for (const g of gaps) gapsBox.append(el('p', 'rep-text gap', g));
  } catch (e) {
    if (session !== s) return;
    gapsBox.innerHTML = ''; gapsBox.append(el('p', 'rep-text s2', 'Couldn\'t look for gaps this time.'));
  }
}

function applyRating(n, rating, rep) {
  const now = Date.now(), was = n.rung || 1;
  (n.reps ||= []).push({ at: now, rung: was, q: rep.q, a: rep.a, gaps: rep.gaps, rating });
  if (rating === 'struggled') { n.due = now + DAY; return; }
  const next = Math.min(5, was + 1);
  let days = was === 5 ? 60 : INTERVALS[next - 1];
  if (rating === 'easy') days = Math.round(days * 1.6);
  n.rung = next; n.due = now + days * DAY;
}

// ---------- to do ----------
function todoItems() {
  const today = startOfDay(Date.now()), items = [];
  for (const n of ctx.notes()) {
    if (n.status !== 'done') continue;
    if (n.type === 'todo' && !(n.todos || []).length) items.push({ n, text: n.text, done: !!n.done, at: n.doneAt, set: v => { n.done = v; n.doneAt = v ? Date.now() : null; } });
    (n.todos || []).forEach(t => items.push({ n, text: t.text, done: !!t.done, at: t.doneAt, set: v => { t.done = v; t.doneAt = v ? Date.now() : null; } }));
  }
  // Open items first (oldest first); finished ones stay visible for the rest of the day.
  return items.filter(i => !i.done || (i.at && i.at >= today)).sort((a, b) => (a.done - b.done) || (a.n.created - b.n.created));
}

// ---------- today's hard thing ----------
async function renderHard() {
  const h = await ctx.db.get('hard').catch(() => null);
  const box = $('hardBody'); box.innerHTML = '';
  if (h && h.day === todayKey() && h.text) {
    const row = el('div', 'hard-row');
    const ck = el('button', 'ck' + (h.done ? ' on' : '')); ck.setAttribute('aria-label', h.done ? 'Mark not done' : 'Mark done');
    ck.innerHTML = h.done ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>' : '';
    ck.onclick = async () => { await ctx.db.set('hard', { ...h, done: !h.done }); renderHard(); renderGlance(); };
    const t = el('span', 'hard-text' + (h.done ? ' done' : ''), h.text);
    t.onclick = async () => { await ctx.db.set('hard', { day: '' }); renderHard(); };
    t.title = 'Tap to change';
    row.append(ck, t); box.append(row);
  } else {
    const inp = el('input', 'hard-in'); inp.placeholder = 'Set one hard thing for today'; inp.id = 'hardInput';
    inp.onkeydown = async e => {
      if (e.key === 'Enter' && inp.value.trim()) { await ctx.db.set('hard', { day: todayKey(), text: inp.value.trim(), done: false }); renderHard(); renderGlance(); }
    };
    box.append(inp);
  }
}

// ---------- focus goals: what you starred as mattering most ----------
const GOAL_RGB = ['255,159,10', '255,55,95', '191,90,242', '48,209,88', '64,200,224', '94,92,230', '172,142,104', '0,199,190'];
let goals = [];
export const getGoals = () => goals;
const activeGoals = () => goals.filter(g => FOCUS_ON && !g.done).sort((a, b) => (b.stars - a.stars) || (a.created - b.created));
const goalColor = g => GOAL_RGB[Math.max(0, goals.indexOf(g)) % GOAL_RGB.length];
const FOCUS_ON = false; // Focus goals are paused for now
const focusGoalId = () => (FOCUS_ON && ctx.settings().focusGoal) || null;
const goalNotes = g => ctx.notes().filter(n => (n.goalIds || []).includes(g.id));

async function loadGoals() { const v = await ctx.db.get('goals').catch(() => null); goals = Array.isArray(v?.items) ? v.items : []; }
async function saveGoals() { await ctx.db.set('goals', { items: goals }); }

export async function addGoals(list, noteId) {
  let added = 0;
  for (const g of list) {
    const key = g.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const have = goals.find(x => x.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === key);
    if (have) { have.stars = Math.max(have.stars, g.stars); continue; }
    goals.push({ id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text: g.text, stars: g.stars || 1, fromNote: noteId || null, created: Date.now() });
    added++;
  }
  await saveGoals(); renderFocus();
  if (added) ctx.toast(`${added} goal${added > 1 ? 's' : ''} pinned to Focus`);
}

async function setFocusGoal(id) {
  await ctx.saveSettings({ focusGoal: id || '' });
  renderFocus(); renderGrid(); renderWriteLabel();
}

function renderFocus() {
  const box = $('focusRow'); if (!box) return;
  box.innerHTML = '';
  const cur = focusGoalId(), list = activeGoals();
  $('focusSub').textContent = list.length ? 'Tap a goal to write toward it and see its days' : '';
  if (!list.length) box.append(el('p', 'focus-empty', 'Star or circle what matters most in a note and it gets pinned here. Or add a goal yourself.'));
  for (const g of list) {
    const ns = goalNotes(g), rgb = goalColor(g), last = ns.length ? Math.max(...ns.map(n => n.created)) : 0;
    const c = el('div', 'goal-card' + (g.id === cur ? ' on' : ''));
    c.style.setProperty('--goal', `rgb(${rgb})`);
    const stars = el('button', 'goal-stars', '★'.repeat(g.stars) + '☆'.repeat(3 - g.stars));
    stars.title = 'Tap to change how much it matters';
    stars.onclick = async e => { e.stopPropagation(); g.stars = g.stars % 3 + 1; await saveGoals(); renderFocus(); };
    c.append(stars, el('p', 'goal-title', g.text));
    // the last 14 days: a dot for each day you wrote toward it
    const dots = el('div', 'goal-dots');
    for (let k = 13; k >= 0; k--) {
      const day = startOfDay(Date.now() - k * DAY), hit = ns.some(n => startOfDay(n.created) === day);
      const dot = el('i'); if (hit) dot.className = 'on'; dots.append(dot);
    }
    c.append(dots);
    c.append(el('p', 'goal-meta', ns.length ? `${ns.length} note${ns.length > 1 ? 's' : ''} · last ${when(last)}` : 'nothing written toward it yet'));
    if (g.id === cur) {
      const acts = el('div', 'goal-acts');
      const ren = el('button', null, 'Rename');
      ren.onclick = e => {
        e.stopPropagation();
        const t = c.querySelector('.goal-title'), inp = el('input', 'goal-rename'); inp.value = g.text; t.replaceWith(inp); inp.focus(); inp.select();
        inp.onclick = ev => ev.stopPropagation();
        inp.onkeydown = ev => { if (ev.key === 'Enter') inp.blur(); };
        inp.onblur = async () => { const v = inp.value.trim(); if (v) { g.text = v; await saveGoals(); } renderFocus(); renderWriteLabel(); };
      };
      const done = el('button', null, 'Reached');
      done.onclick = async e => { e.stopPropagation(); g.done = true; g.doneAt = Date.now(); await saveGoals(); await setFocusGoal(null); ctx.toast(`${g.text}: marked as reached`); };
      acts.append(ren, done); c.append(acts);
    }
    c.onclick = () => setFocusGoal(g.id === cur ? null : g.id);
    box.append(c);
  }
  const add = el('div', 'goal-card add');
  add.append(el('span', 'goal-plus', '+'), el('p', 'goal-meta', 'Add a goal'));
  add.onclick = () => {
    if (add.querySelector('input')) return;
    add.innerHTML = '';
    const inp = el('input', 'goal-rename'); inp.placeholder = 'What matters to you?'; add.append(inp); inp.focus();
    inp.onkeydown = async ev => { if (ev.key === 'Enter' && inp.value.trim()) { await addGoals([{ text: inp.value.trim(), stars: 1 }], null); } if (ev.key === 'Escape') renderFocus(); };
    inp.onblur = () => setTimeout(renderFocus, 150);
  };
  box.append(add);
}

// ---------- library: what you're reading, watching and working on ----------
const KIND_RGB = { Reading: '48,209,88', Watching: '255,159,10', Listening: '64,200,224', 'Working on': '94,92,230' };
let library = [];

function kindFor(host) {
  if (/youtu|vimeo|twitch|netflix|tiktok/.test(host)) return 'Watching';
  if (/spotify|podcast|soundcloud|overcast|pocketcasts/.test(host)) return 'Listening';
  if (/github|figma|notion|docs\.google|linear|replit|codepen/.test(host)) return 'Working on';
  return 'Reading';
}

function titleFrom(url, host) {
  try {
    const u = new URL(url);
    if (/youtu/.test(host)) return 'YouTube video';
    // Walk back through the path for the first part that reads like words (skipping ids and dates).
    const segs = u.pathname.split('/').filter(Boolean).reverse();
    for (let seg of segs) {
      seg = decodeURIComponent(seg).replace(/\.(html?|php|aspx?|pdf)$/i, '').replace(/[-_+]+/g, ' ').replace(/\b[0-9a-f]{8,}\b/gi, '').replace(/\b\d+\b/g, '').trim();
      if (seg.length >= 4 && /[a-z]{3}/i.test(seg) && seg.includes(' ')) return seg.charAt(0).toUpperCase() + seg.slice(1);
    }
    const last = (segs[0] || '').replace(/\.(html?|php|aspx?|pdf)$/i, '');
    if (/^[a-z]{3,}$/i.test(last) && !/^(index|watch|home|article|post|p)$/i.test(last)) return last.charAt(0).toUpperCase() + last.slice(1);
    return host;
  } catch { return host; }
}

async function loadLibrary() {
  const v = await ctx.db.get('library').catch(() => null);
  library = Array.isArray(v?.items) ? v.items : [];
  // Bring over the source set the old way, so nothing is lost.
  const legacy = ctx.settings().source;
  if (legacy && !library.some(i => i.title === legacy)) {
    library.unshift({ id: 'l' + Date.now().toString(36), url: '', host: '', title: legacy, kind: 'Reading', added: Date.now() });
    await saveLibrary();
  }
}
async function saveLibrary() { await ctx.db.set('library', { items: library }); }

const notesFor = item => ctx.notes().filter(n => (n.sourceId && n.sourceId === item.id) || (!n.sourceId && n.source && n.source === item.title));

// A line in your own words worth showing on the card: not the title, not a bare list item.
function bestLine(list, title = '') {
  const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]+/g, '').trim();
  const t = norm(title).slice(0, 24);
  for (const n of list.filter(m => (m.text || '').trim() && !/^\s*\[/.test(m.text)).sort((a, b) => b.created - a.created)) {
    const lines = n.text.split(/\n+/).map(l => l.replace(/^[\s•◦\-–*↳>\d.)]+/, '').replace(/["“”]/g, '').trim());
    const good = lines.find(l => l.length >= 12 && l.length <= 150 && (!t || !norm(l).startsWith(t)) && !/substack|youtube|^by\s/i.test(l) && /[a-z]{3}/i.test(l));
    if (good) return good.charAt(0).toUpperCase() + good.slice(1);
  }
  return '';
}

async function addToLibrary(raw) {
  const v = raw.trim(); if (!v) return false;
  let item;
  if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(v) && !/\s/.test(v)) {
    const url = /^https?:\/\//i.test(v) ? v : 'https://' + v;
    const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
    item = { id: 'l' + Date.now().toString(36), url, host, title: titleFrom(url, host), kind: kindFor(host), added: Date.now() };
  } else {
    item = { id: 'l' + Date.now().toString(36), url: '', host: '', title: v, kind: 'Reading', added: Date.now() };
  }
  library.unshift(item);
  await saveLibrary();
  await setCurrent(item);
  renderLibrary();
  return item;
}

// When a card is only named after its website, take the title your note gives it.
export async function nameSourceFromNote(sourceId, title) {
  const it = library.find(i => i.id === sourceId);
  if (!it || !title) return;
  const generic = !it.renamed && (it.title === it.host || /^(youtube video|substack\.com|medium\.com)$/i.test(it.title));
  if (!generic) return;
  const old = it.title; it.title = title; await saveLibrary();
  if (ctx.settings().sourceId === it.id) await ctx.saveSettings({ source: title });
  for (const n of ctx.notes()) if (n.sourceId === it.id && n.source === old) { n.source = title; ctx.db.putNote(n).catch(() => {}); }
  renderLibrary(); renderWriteLabel();
}

// Used by the canvas's source chip.
export async function addSource(v) { const it = await addToLibrary(v); if (it) ctx.toast(`writing about ${it.title}`); return it; }
export async function clearSource() { await setCurrent(null); }

async function setCurrent(item) {
  await ctx.saveSettings(item ? { source: item.title, sourceId: item.id } : { source: '', sourceId: '' });
  renderWriteLabel(); renderLibrary();
}

function renderLibrary() {
  const box = $('libGrid'); if (!box) return;
  box.innerHTML = '';
  const cur = ctx.settings().sourceId;
  const items = library.filter(i => !i.done).concat(library.filter(i => i.done));
  if (!items.length) {
    box.append(el('p', 's2 empty', 'Paste a link to an article, video or project, or type the name of a book. It lands here as a card, and everything you write while it is selected is tied to it.'));
    return;
  }
  for (const it of items) {
    const list = notesFor(it), rgb = KIND_RGB[it.kind] || KIND_RGB.Reading;
    const c = el('div', 'lib-card' + (it.id === cur ? ' on' : '') + (it.done ? ' done' : ''));
    const top = el('div', 'lib-top');
    const kind = el('span', 'lib-kind', it.done ? 'Finished' : it.kind); kind.style.color = `rgb(${rgb})`;
    top.append(kind);
    if (list.length) top.append(el('span', 'lib-count', String(list.length)));
    c.append(top);
    const title = el('p', 'lib-title', it.title);
    title.title = 'Tap to rename';
    title.onclick = e => {
      e.stopPropagation();
      const inp = el('input', 'lib-rename'); inp.value = it.title;
      title.replaceWith(inp); inp.focus(); inp.select();
      const done = async () => { const v = inp.value.trim(); if (v && v !== it.title) { const old = it.title; it.title = v; it.renamed = true; await saveLibrary(); if (ctx.settings().sourceId === it.id || ctx.settings().source === old) await ctx.saveSettings({ source: v }); } renderLibrary(); renderWriteLabel(); };
      inp.onblur = done; inp.onkeydown = ev => { if (ev.key === 'Enter') inp.blur(); if (ev.key === 'Escape') { inp.value = it.title; inp.blur(); } };
    };
    c.append(title);
    const line = bestLine(list, it.title);
    if (line) c.append(el('p', 'lib-quote', `“${line}”`));
    const foot = el('div', 'lib-foot');
    foot.append(el('span', 'lib-host s2', it.host || (list.length ? `${list.length} note${list.length > 1 ? 's' : ''}` : 'added ' + new Date(it.added).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))));
    const acts = el('span', 'lib-acts');
    if (it.url && /^https:\/\//i.test(it.url)) { const a = el('a', 'lib-act'); a.innerHTML = ICON.open; a.href = it.url; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Open the link'; a.setAttribute('aria-label', 'Open the link'); a.onclick = e => e.stopPropagation(); acts.append(a); }
    const fin = iconBtn(it.done ? 'back' : 'check', 'lib-act', it.done ? 'Back to active' : 'Mark finished');
    fin.onclick = async e => { e.stopPropagation(); it.done = !it.done; if (it.done && cur === it.id) await setCurrent(null); await saveLibrary(); renderLibrary(); renderAgenda(); };
    acts.append(fin);
    foot.append(acts); c.append(foot);
    c.onclick = async () => { await setCurrent(it.id === ctx.settings().sourceId ? null : it); if (ctx.settings().sourceId) focusWriteCard(); };
    box.append(c);
  }
}

// ---------- the write card: Pencil or keyboard, right on Today ----------
let card = null, cardMode = 'pen';
const startHeight = () => (innerWidth >= 700 ? 280 : 220);
function cardHeight() { return Math.max(startHeight(), Math.min(640, parseInt($('wcInk').style.height) || startHeight())); }

function renderWriteLabel() {
  if (!$('wcLabel')) return;
  const s = ctx.settings(), dive = ctx.currentDive?.();
  const lbl = $('wcLabel'), clr = $('wcClear');
  const fg = FOCUS_ON && goals.find(g => g.id === s.focusGoal && !g.done);
  if (dive) { lbl.textContent = `Exploring · ${dive.text}`; clr.hidden = false; clr.onclick = () => { ctx.setDive(null); renderWriteLabel(); }; }
  else if (fg) { lbl.textContent = `Toward · ${fg.text}${s.source ? ' · ' + s.source : ''}`; clr.hidden = false; clr.onclick = () => setFocusGoal(null); }
  else if (s.source) {
    const it = library.find(i => i.id === s.sourceId);
    lbl.textContent = `${it?.kind || 'Reading'} · ${s.source}`; clr.hidden = false; clr.onclick = () => setCurrent(null);
  } else { lbl.textContent = 'Writing freely'; clr.hidden = true; }
}

function setCardMode(m) {
  cardMode = m;
  $('writeCard').classList.toggle('typing', m === 'type');
  $('qt').hidden = m !== 'type';
  $('wcInk').hidden = m === 'type';
  $('cardPens').hidden = m === 'type';
  $('wcUndo').hidden = m === 'type';
  for (const b of document.querySelectorAll('#wcMode [data-m]')) b.classList.toggle('on', b.dataset.m === m);
  if (m === 'pen') requestAnimationFrame(() => card.resize());
  updateCardHint();
}

function updateCardHint() {
  const empty = cardMode === 'type' ? !$('qt').value.trim() : !card.hasInk;
  $('wcHint').hidden = !(cardMode === 'pen' && !card.hasInk);
  $('wcKeep').classList.toggle('dim', empty);
}

function focusWriteCard() { ctx.showWrite(); } // questions are answered on the canvas

function autosize(t) { t.style.height = 'auto'; t.style.height = Math.max(120, Math.min(420, t.scrollHeight)) + 'px'; }

let keeping = false;
async function keepCard() {
  if (keeping) return; // one tap, one note
  keeping = true; $('wcKeep').disabled = true;
  try { await keepCardInner(); } finally { keeping = false; $('wcKeep').disabled = false; }
}
// The kept thought shrinks into today's square on the calendar, which then glows.
function flyToToday(fromEl, imgSrc, text) {
  try {
    const cv = $('hGrid').querySelector('canvas'), cell = gridCells.find(c => c.t === startOfDay(Date.now()));
    if (!cv || !cell || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const a = fromEl.getBoundingClientRect(), g = cv.getBoundingClientRect();
    const tx = g.left + cell.X + cell.w / 2, ty = g.top + cell.Y + cell.h / 2;
    const ghost = el(imgSrc ? 'img' : 'div', 'fly-ghost');
    if (imgSrc) ghost.src = imgSrc; else ghost.textContent = text.slice(0, 160);
    Object.assign(ghost.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
    document.body.append(ghost);
    const dx = tx - (a.left + a.width / 2), dy = ty - (a.top + a.height / 2), s = Math.max(.02, cell.w / a.width);
    ghost.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1, borderRadius: '20px' },
      { transform: `translate(${dx * .35}px, ${dy * .2 - 40}px) scale(.45)`, opacity: .95, offset: .4 },
      { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: .2, borderRadius: '50%' },
    ], { duration: 720, easing: 'cubic-bezier(.5,0,.2,1)' }).onfinish = () => {
      ghost.remove();
      const glow = el('div', 'cell-glow');
      Object.assign(glow.style, { left: (g.left + cell.X - 4) + 'px', top: (g.top + cell.Y - 4) + 'px', width: (cell.w + 8) + 'px', height: (cell.h + 8) + 'px' });
      document.body.append(glow);
      glow.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1.25)', offset: .35 }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 900, easing: 'ease-out' }).onfinish = () => glow.remove();
    };
  } catch (e) { /* decoration only */ }
}

async function keepCardInner() {
  $('qtErr').textContent = '';
  try {
    if (cardMode === 'type') {
      const v = $('qt').value.trim();
      if (!v) { $('qtErr').textContent = 'Write something first.'; return; }
      await ctx.addTextNote(v);
      flyToToday($('qt'), null, v);
      $('qt').value = ''; autosize($('qt'));
    } else {
      if (!card.hasInk) { $('qtErr').textContent = 'Write or draw something first.'; return; }
      await ctx.addInkNote(card.strokes);
      flyToToday($('wcInk'), $('wcInk').toDataURL('image/png'));
      card.take(); $('wcInk').style.height = startHeight() + 'px'; card.resize();
    }
  } catch (e) { console.error(e); $('qtErr').textContent = `Couldn't save: ${ctx.saveError(e)}. Your work is still here.`; return; }
  renderWriteLabel(); updateCardHint(); refresh();
}

function initWriteCard() {
  card = new ctx.InkSurface($('wcInk'), {
    inkColor: () => '#1d1b18', // the card is always paper
    fingerDraw: () => !!ctx.settings().fingerDraw,
    scrollable: true,
    onChange: () => updateCardHint(),
    onStart: () => { $('wcHint').hidden = true; },
    onGrow: () => { const h = cardHeight(); if (h < 640) { $('wcInk').style.height = Math.min(640, h + 180) + 'px'; card.resize(); } },
  });
  $('wcInk').style.height = startHeight() + 'px';
  ctx.bindPens($('cardPens'), card);
  for (const b of document.querySelectorAll('#wcMode [data-m]')) b.onclick = () => { setCardMode(b.dataset.m); if (b.dataset.m === 'type') $('qt').focus(); ctx.saveSettings({ writeMode: b.dataset.m }); };
  $('wcUndo').onclick = () => card.undo();
  $('wcKeep').onclick = keepCard;
  $('wcExpand').onclick = () => {
    if (cardMode === 'type') { const v = $('qt').value; $('qt').value = ''; ctx.openWriteText(v); }
    else { const s = card.take(); ctx.openWriteWith(s); }
  };
  $('wcLink').onclick = () => { $('libUrl').focus(); $('libUrl').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  const qt = $('qt');
  qt.oninput = () => { $('qtErr').textContent = ''; autosize(qt); updateCardHint(); };
  qt.onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey && innerWidth > 900)) { e.preventDefault(); keepCard(); } };
  const pref = ctx.settings().writeMode || (matchMedia('(hover: hover) and (pointer: fine)').matches ? 'type' : 'pen');
  setCardMode(pref);
  $('libForm').onsubmit = async e => {
    e.preventDefault();
    const v = $('libUrl').value.trim();
    if (!v) { $('libErr').textContent = 'Paste a link or type a name first.'; return; }
    $('libErr').textContent = '';
    const it = await addToLibrary(v); $('libUrl').value = '';
    ctx.toast(`added · writing about ${it.title}`);
  };
  $('libUrl').oninput = () => { $('libErr').textContent = ''; };
}

// ---------- icons: one thin, rounded family ----------
const ICON = {
  open: '<svg viewBox="0 0 24 24"><path d="M14 5h5v5M19 5l-8 8M18 14v4a1 1 0 01-1 1H6a1 1 0 01-1-1V7a1 1 0 011-1h4"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/></svg>',
};
const iconBtn = (name, cls, label) => { const b = el('button', cls); b.innerHTML = ICON[name]; b.setAttribute('aria-label', label); b.title = label; return b; };

// ---------- From Loom: your notes in their own form, then what Loom noticed ----------
let threadShown = 5;
const timeLabel = t => new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function noteEmbed(n, label) {
  const e = el('button', 'embed');
  e.append(el('span', 'embed-src', label));
  if (n.kind !== 'text' && n.strokes?.length) {
    const cv = renderNote(n, { maxW: 900, maxH: 4000, color: isDarkHome() ? '#f2efe8' : '#22201c' });
    cv.className = 'embed-ink'; e.append(cv);
  }
  const lines = (n.text || '').split(/\n+/).map(l => l.replace(/^[\s•◦\-–*↳>]+/, '').trim()).filter(Boolean);
  const hl = (n.highlights || []).filter(Boolean);
  const q = el('p', 'embed-text');
  if (hl.length) { for (const h of hl.slice(0, 2)) { const m = el('mark', null, h); q.append(m, document.createTextNode(' ')); } }
  else q.textContent = lines.slice(0, n.kind === 'text' ? 4 : 2).join(' · ').slice(0, 220);
  if (q.textContent.trim()) e.append(q);
  e.onclick = () => ctx.openSheet(n);
  return e;
}

function bubble(text, kind, onTap) {
  const b = el('button', 'bub' + (kind ? ' ' + kind : ''), text);
  if (onTap) b.onclick = onTap; else b.disabled = true;
  return b;
}

async function renderLoom() {
  const box = $('loomThread'); if (!box) return;
  box.innerHTML = '';
  const done = ctx.notes().filter(n => n.status === 'done' && !n.root).sort((a, b) => b.created - a.created);
  const pending = ctx.notes().filter(n => n.status === 'pending').length;
  let asks = 0; for (const n of done) { if (n.ask) asks++; asks += (n.questions || []).filter(q => !q.done).length; }
  $('loomSub').textContent = pending ? `reading ${pending} new note${pending > 1 ? 's' : ''}…` : asks ? `${asks} question${asks > 1 ? 's' : ''} waiting` : '';
  const g = await ctx.db.get('gap').catch(() => null);
  if (g?.question && !g.done) {
    const grp = el('div', 'grp-thread');
    grp.append(el('p', 'ts', `Across your notes · ${timeLabel(g.at)}`));
    grp.append(bubble(g.question, 'loom', () => explore({ text: g.question, noteId: g.ids?.[0] || null, idx: -1 })));
    box.append(grp);
  }
  if (!done.length) {
    box.append(el('p', 'empty', pending ? 'Loom is reading what you just wrote…' : 'Write something and Loom will reply here with what it notices: the questions in your thinking, and how it connects.'));
    $('loomMore').hidden = true; return;
  }
  for (const n of done.slice(0, threadShown)) {
    const grp = el('div', 'grp-thread');
    grp.append(el('p', 'ts', timeLabel(n.created)));
    grp.append(noteEmbed(n, `Your note${n.source ? ' · ' + n.source : ''}`));
    if (n.ask) grp.append(bubble(n.ask, 'loom', () => explore({ text: n.ask, noteId: n.id, idx: -2 })));
    (n.questions || []).forEach((q, idx) => { if (!q.done && idx < 2) grp.append(bubble(`You asked: ${q.text}`, 'mine', () => explore({ text: q.text, noteId: n.id, idx }))); });
    const link = (n.links || [])[0], other = link && ctx.notes().find(m => m.id === link.id);
    if (other) {
      const c = noteEmbed(other, `Connected · ${link.reason || 'related'}`); c.classList.add('linked'); grp.append(c);
    }
    const parts = [];
    if ((n.links || []).length) parts.push(`${n.links.length} connection${n.links.length > 1 ? 's' : ''}`);
    const openQ = (n.questions || []).filter(q => !q.done).length; if (openQ) parts.push(`${openQ} open question${openQ > 1 ? 's' : ''}`);
    if (n.cluster) parts.push(n.cluster);
    if (parts.length) grp.append(el('p', 'thread-meta', '↳ ' + parts.join(' · ')));
    box.append(grp);
  }
  $('loomMore').hidden = done.length <= threadShown;
}

// ---------- the memory ring: four weeks of notes, with a hand sweeping round ----------
let ringRaf = 0, ringAngle = -Math.PI / 2;
function drawRing() {
  const cv = $('ring'); if (!cv) return;
  const S = 76, d = devicePixelRatio || 1;
  if (cv.width !== S * d) { cv.width = S * d; cv.height = S * d; cv.style.width = cv.style.height = S + 'px'; }
  const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, S, S);
  const c = S / 2, ink = (document.getElementById('home').classList.contains('wall-light')) ? '34,32,28' : '245,240,230';
  const now = Date.now(), weekStart = startOfDay(now) - new Date().getDay() * DAY;
  for (let w = 0; w < 4; w++) {
    const r = 12 + w * 7;
    x.strokeStyle = `rgba(${ink},.1)`; x.lineWidth = 4.5; x.beginPath(); x.arc(c, c, r, 0, 6.283); x.stroke();
  }
  for (const n of ctx.notes()) {
    const w = Math.floor((weekStart + 7 * DAY - n.created) / (7 * DAY)); if (w < 0 || w > 3) continue;
    const r = 12 + w * 7, f = ((n.created - (weekStart - w * 7 * DAY)) / (7 * DAY));
    const a0 = -Math.PI / 2 + f * 6.283, len = .12 + Math.min(.35, (n.text || '').length / 2400);
    x.strokeStyle = `rgba(${ink},.85)`; x.lineWidth = 4.5; x.beginPath(); x.arc(c, c, r, a0, a0 + len); x.stroke();
  }
  x.strokeStyle = '#FF453A'; x.lineWidth = 4.5; x.lineCap = 'round';
  x.beginPath(); x.arc(c, c, 33, ringAngle, ringAngle + .28); x.stroke(); x.lineCap = 'butt';
}
function spinRing() {
  cancelAnimationFrame(ringRaf);
  let last = 0;
  const tick = t => {
    if (document.hidden || !$('home').classList.contains('active')) { ringRaf = requestAnimationFrame(tick); return; }
    if (t - last > 33) { ringAngle += .012; drawRing(); last = t; }
    ringRaf = requestAnimationFrame(tick);
  };
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) ringRaf = requestAnimationFrame(tick); else drawRing();
}

// ---------- blocks: drag the page into your own order ----------
const BLOCKS = ['write', 'glance', 'writing', 'year', 'library'];
function applyOrder() {
  const host = $('blocks'), saved = ctx.settings().blockOrder;
  const fresh = !Array.isArray(saved) || !saved.includes('writing'); // older saved orders predate this layout
  const order = fresh ? BLOCKS : saved.filter(k => BLOCKS.includes(k)).concat(BLOCKS.filter(k => !saved.includes(k)));
  for (const k of order) { const b = host.querySelector(`.blk[data-k="${k}"]`); if (b) host.append(b); }
}
function bindDrag() {
  for (const g of document.querySelectorAll('#blocks .grip')) {
    g.addEventListener('pointerdown', e => {
      e.preventDefault();
      const blk = g.closest('.blk'), host = $('blocks');
      let startY = e.clientY, base = blk.getBoundingClientRect().top;
      blk.classList.add('dragging'); try { g.setPointerCapture(e.pointerId); } catch {}
      const move = ev => {
        const dy = ev.clientY - startY;
        blk.style.transform = `translateY(${dy}px) scale(1.01) rotate(-.4deg)`;
        const mid = blk.getBoundingClientRect().top + blk.offsetHeight / 2;
        for (const s of [...host.children]) {
          if (s === blk) continue;
          const r = s.getBoundingClientRect(), sm = r.top + r.height / 2;
          const before = s.compareDocumentPosition(blk) & Node.DOCUMENT_POSITION_FOLLOWING;
          if ((before && mid > sm) || (!before && mid < sm)) {
            host.insertBefore(blk, before ? s.nextSibling : s);
            const nb = blk.getBoundingClientRect().top - dy; startY += nb - base; base = nb;
            blk.style.transform = `translateY(${ev.clientY - startY}px) scale(1.01) rotate(-.4deg)`;
            break;
          }
        }
      };
      const up = async () => {
        g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
        blk.classList.remove('dragging'); blk.style.transform = '';
        await ctx.saveSettings({ blockOrder: [...host.children].map(b => b.dataset.k).filter(Boolean) });
        renderGrid(); card?.resize();
      };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
  }
}

// ---------- your thinking: threads of your notes, your own key lines, and what to work at ----------
let threadsShown = 6;

function keyLines(notes, max = 2) {
  const out = [], seen = new Set();
  const clean = l => l.replace(/^[\s•◦\-–*↳>\d.)]+/, '').replace(/["“”]/g, '').trim();
  for (const n of notes) for (const h of n.highlights || []) { const c = clean(h); if (c && !seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); out.push({ text: c, hl: true }); } }
  for (const n of notes) {
    if (out.length >= max) break;
    const lines = (n.text || '').split(/\n+/).map(clean).filter(l => l.length >= 14 && l.length <= 150 && l.split(/\s+/).length >= 6 && /[a-z]{3}/i.test(l) && !/substack|youtube|^to do\b/i.test(l) && !(n.source && l.toLowerCase().startsWith(n.source.toLowerCase().slice(0, 20))));
    const pick = lines.find(l => /[.?!]$|:/.test(l)) || lines[0];
    if (pick && !seen.has(pick.toLowerCase())) { seen.add(pick.toLowerCase()); out.push({ text: pick, hl: false }); }
  }
  return out.slice(0, max);
}

function workItems(notes) {
  const items = [];
  for (const n of notes) {
    if (askOpen(n)) items.push({ kind: 'Loom asks', text: n.ask, rank: 0, act: () => explore({ text: n.ask, noteId: n.id, idx: -2 }) });
    (n.questions || []).forEach((q, idx) => { if (!q.done) items.push({ kind: 'Your question', text: q.text, rank: 1, act: () => explore({ text: q.text, noteId: n.id, idx }) }); });
    if (isRemember(n) && n.due && n.due <= Date.now()) items.push({ kind: `Review · ${RUNGS[(n.rung || 1) - 1]}`, text: 'Recall it from memory, then push it further', rank: 2, act: startReps });
    (n.todos || []).forEach(t => { if (!t.done) items.push({ kind: 'To do', text: t.text, rank: 3, act: () => openAgenda('todo') }); });
  }
  return items.sort((a, b) => a.rank - b.rank);
}

// Replies to Loom live inside the note they answer.
const repliesTo = list => { const ids = new Set(list.map(n => n.id)); return ctx.notes().filter(n => n.root && ids.has(n.root)); };

function threads() {
  const map = new Map();
  for (const n of ctx.notes()) {
    if (n.root) continue;
    const key = n.sourceId ? 's:' + n.sourceId : n.source ? 's:' + n.source : 'a:' + (n.cluster || (n.status === 'pending' ? 'New' : 'Unsorted'));
    const t = map.get(key) || { key, title: n.source || n.cluster || (n.status === 'pending' ? 'Just written' : 'Unsorted'), isSource: !!(n.sourceId || n.source), notes: [], last: 0 };
    t.notes.push(n); t.last = Math.max(t.last, n.created, ...(n.reps || []).map(r => r.at)); map.set(key, t);
  }
  const list = [...map.values()];
  for (const t of list) {
    t.notes.sort((a, b) => b.created - a.created);
    t.work = workItems(t.notes.concat(repliesTo(t.notes)));
    const rem = t.notes.filter(isRemember);
    t.rung = rem.length ? rem.reduce((s, n) => s + (n.rung || 1), 0) / rem.length : 0;
    const it = t.isSource ? library.find(i => i.id === t.notes[0].sourceId || i.title === t.title) : null;
    t.kind = it?.kind || (t.isSource ? 'Reading' : null);
    // what needs you most: open work first, then recency
    t.score = t.work.filter(w => w.rank <= 2).length * 3 + t.work.length + (Date.now() - t.last < 3 * DAY ? 2 : 0);
  }
  return list.sort((a, b) => b.score - a.score || b.last - a.last);
}

function threadCard(t) {
  const c = el('article', 'th-card');
  const head = el('div', 'thc-head');
  const titleWrap = el('div', 'thc-tw');
  if (t.kind) { const k = el('span', 'thc-kind', t.kind); k.style.color = `rgb(${KIND_RGB[t.kind] || KIND_RGB.Reading})`; titleWrap.append(k); }
  else if (t.notes[0].cluster) { const k = el('span', 'thc-kind', 'Area'); k.style.color = `rgb(${areaRGB(t.notes[0].cluster)})`; titleWrap.append(k); }
  titleWrap.append(el('h3', 'thc-title', t.title));
  head.append(titleWrap);
  if (t.rung) {
    const lad = el('span', 'thc-ladder'); lad.title = `How far up the question ladder: ${RUNGS[Math.round(t.rung) - 1]}`;
    for (let i = 1; i <= 5; i++) lad.append(el('i', i <= Math.round(t.rung) ? 'on' : ''));
    head.append(lad);
  }
  c.append(head);
  const lines = keyLines(t.notes);
  if (lines.length) {
    const q = el('div', 'thc-lines');
    for (const l of lines) { const p = el('p', 'thc-line'); if (l.hl) p.append(el('mark', null, l.text)); else p.textContent = l.text; q.append(p); }
    c.append(q);
  } else if (t.notes.some(n => n.status === 'pending')) c.append(el('p', 'thc-line muted', 'Loom is reading this…'));
  const work = t.work.filter(w => w.rank > 0); // Loom's own questions show as the conversation below
  if (work.length) {
    const w = el('div', 'thc-work');
    w.append(el('p', 'thc-wl', 'Work at'));
    for (const it of work.slice(0, 3)) {
      const b = el('button', 'thc-item' + (it.rank === 0 ? ' loom' : ''));
      b.append(el('span', 'thc-ik', it.kind), el('span', 'thc-it', it.text));
      b.onclick = it.act; w.append(b);
    }
    if (work.length > 3) { const m = el('button', 'thc-more', `${work.length - 3} more`); m.onclick = () => openAgenda(work[3].rank >= 3 ? 'todo' : 'dive'); w.append(m); }
    c.append(w);
  }
  const foot = el('button', 'thc-foot');
  foot.textContent = `${t.notes.length} note${t.notes.length > 1 ? 's' : ''} · last ${when(t.last)}`;
  foot.onclick = () => ctx.openSheet(t.notes[0]);
  c.append(foot);
  return c;
}

function renderWriting() {
  const box = $('writingGrid'); if (!box) return;
  box.innerHTML = '';
  const list = threads();
  const open = list.reduce((s, t) => s + t.work.length, 0);
  $('writingSub').textContent = list.length ? `${list.length} thread${list.length > 1 ? 's' : ''}${open ? ` · ${open} thing${open > 1 ? 's' : ''} to work at` : ''}` : '';
  if (!list.length) { box.append(el('p', 'w-empty', 'Your threads of thinking will gather here, with what to work at next.')); $('writingMore').hidden = true; return; }
  for (const t of list.slice(0, threadsShown)) box.append(threadCard(t));
  $('writingMore').hidden = list.length <= threadsShown;
  $('writingMore').textContent = `Show more threads (${list.length - threadsShown})`;
}

// ---------- at a glance ----------
async function renderGlance() {
  if (!$('gReview')) return;
  const g = await ctx.db.get('gap').catch(() => null);
  $('gReview').textContent = due().length;
  $('gDive').textContent = diveItems().length + (g?.question && !g.done ? 1 : 0);
  $('gTodo').textContent = todoItems().filter(t => !t.done).length;
  const h = await ctx.db.get('hard').catch(() => null);
  const set = h && h.day === todayKey() && h.text;
  $('gHard').textContent = set ? h.text : 'Set one';
  document.querySelector('.tile.hard').classList.toggle('done', !!(set && h.done));
  for (const t of document.querySelectorAll('.glance .tile[data-open]')) {
    const n = t.querySelector('.tile-n'); if (n) t.classList.toggle('zero', n.textContent === '0');
  }
}

function openAgenda(tab) {
  if (tab !== 'hard') agTab = tab;
  renderAgenda(); renderHard();
  $('agendaSheet').classList.remove('hidden');
  if (tab === 'hard') setTimeout(() => $('hardInput')?.focus(), 250);
}

// ---------- agenda: your thinking, sorted ----------
let agTab = 'review';

function diveItems() {
  const items = [];
  for (const n of ctx.notes()) (n.questions || []).forEach((q, idx) => { if (!q.done) items.push({ kind: 'Your question', text: q.text, sub: `${new Date(n.created).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}${n.source ? ' · ' + n.source : ''}`, n, idx, at: n.created }); });
  items.sort((a, b) => b.at - a.at);
  for (const g of activeGoals()) {
    const ns = goalNotes(g), last = ns.length ? Math.max(...ns.map(n => n.created)) : g.created;
    const quiet = Math.round((Date.now() - last) / DAY);
    if (quiet >= 10 && !(g.snoozed && Date.now() - g.snoozed < 10 * DAY))
      items.unshift({ kind: 'Quiet goal', text: `${g.text}: nothing written toward it in ${quiet} days. What is one small step?`, sub: '★'.repeat(g.stars), goal: g, at: last });
  }
  for (const it of library) {
    if (it.done) continue;
    const list = notesFor(it); if (!list.length) continue;
    const last = Math.max(...list.map(n => n.created));
    if (Date.now() - last > 14 * DAY) items.push({ kind: 'Unfinished', text: `${it.title}: you stopped after ${list.length} note${list.length > 1 ? 's' : ''}`, sub: `last note ${when(last)}`, item: it, at: last });
  }
  return items;
}

async function renderAgenda() {
  const box = $('agBody'), foot = $('agFoot'), sub = $('agSub'); if (!box) return;
  box.innerHTML = ''; foot.innerHTML = '';
  const dueList = due(), dives = diveItems(), todos = todoItems().filter(t => !t.done);
  const counts = { review: dueList.length, dive: dives.length, todo: todos.length };
  for (const b of document.querySelectorAll('#agSeg [data-a]')) {
    b.classList.toggle('on', b.dataset.a === agTab);
    b.dataset.count = counts[b.dataset.a] ? String(counts[b.dataset.a]) : '';
  }
  $('tbReps').dataset.badge = dueList.length ? String(dueList.length) : '';
  const row = (tag, text, small, onOpen, onTick) => {
    const r = el('div', 'ag-row');
    const ck = el('button', 'ck'); ck.setAttribute('aria-label', 'Mark done');
    if (onTick) ck.onclick = async e => { e.stopPropagation(); ck.classList.add('on'); r.classList.add('gone'); await onTick(); setTimeout(renderAgenda, 250); };
    else ck.hidden = true;
    const mid = el('div', 'ag-mid');
    if (tag) mid.append(el('span', 'ag-tag', tag));
    mid.append(el('span', 'ag-text', text));
    if (small) mid.append(el('span', 'ag-sub s2', small));
    r.append(ck, mid);
    if (onOpen) { r.classList.add('tap'); mid.onclick = onOpen; }
    box.append(r);
  };
  if (agTab === 'review') {
    sub.textContent = dueList.length ? 'Due now, from your Remember notes' : '';
    if (!dueList.length) box.append(el('p', 's2 empty', 'Nothing due. Notes from what you read, watch or learn become reviews here, spaced out so they stick.'));
    for (const n of dueList.slice(0, 6)) row(RUNGS[(n.rung || 1) - 1], (n.text || 'A handwritten note').replace(/\s+/g, ' ').slice(0, 110), `${n.cluster || ''}${n.source ? ' · ' + n.source : ''}`, () => ctx.openSheet(n));
    const st = el('button', 'btn-blue wide' + (dueList.length ? '' : ' quiet'), dueList.length ? `Start reps · about ${Math.max(2, dueList.length * 2)} min` : 'Practice early');
    st.onclick = startReps; if (dueList.length || ctx.notes().some(isRemember)) foot.append(st);
  } else if (agTab === 'dive') {
    sub.textContent = dives.length ? 'Questions you raised, and threads you left hanging. Tap one to explore it.' : '';
    const g = await ctx.db.get('gap').catch(() => null);
    if (g?.question && !g.done) row('A gap', g.question, g.about || 'from across your notes', () => explore({ text: g.question, noteId: g.ids?.[0] || null, idx: -1 }), async () => { await ctx.db.set('gap', { ...g, done: true }); });
    if (!dives.length && !(g?.question && !g.done)) box.append(el('p', 's2 empty', 'When you ask a question in a note, it lands here so it doesn\'t get lost.'));
    for (const d of dives.slice(0, 8)) {
      if (d.goal) row(d.kind, d.text, d.sub, async () => { await setFocusGoal(d.goal.id); focusWriteCard(); }, async () => { d.goal.snoozed = Date.now(); await saveGoals(); });
      else if (d.n) row(d.kind, d.text, d.sub, () => explore({ text: d.text, noteId: d.n.id, idx: d.idx }), async () => { d.n.questions[d.idx].done = true; d.n.questions[d.idx].doneAt = Date.now(); await ctx.db.putNote(d.n); });
      else row(d.kind, d.text, d.sub, async () => { await setCurrent(d.item); focusWriteCard(); }, async () => { d.item.done = true; await saveLibrary(); renderLibrary(); });
    }
    if (ctx.notes().filter(n => n.status === 'done').length >= 3) {
      const b = el('button', 'btn-quiet', 'Look for a gap in my thinking');
      b.onclick = async () => {
        b.disabled = true; b.textContent = 'Looking across your notes…';
        try { const out = await findGap(ctx.apiKey(), ctx.notes()); if (out.question) await ctx.db.set('gap', { ...out, at: Date.now() }); }
        catch (e) { ctx.toast(repErrorCopy(e).toLowerCase()); }
        renderAgenda();
      };
      foot.append(b);
    }
  } else {
    const items = todoItems();
    sub.textContent = items.length ? 'Actions pulled from your notes' : '';
    if (!items.length) box.append(el('p', 's2 empty', 'Clear actions from your notes land here.'));
    for (const it of items.slice(0, 10)) {
      row('', it.text, it.n.source || it.n.cluster || '', () => ctx.openSheet(it.n), async () => { it.set(true); await ctx.db.putNote(it.n); });
      if (it.done) box.lastChild.classList.add('done');
    }
  }
}

function explore(d) {
  $('agendaSheet')?.classList.add('hidden'); $('threadSheet')?.classList.add('hidden');
  if (d.idx === -2) d = { ...d, idx: -3 }; // Loom's own question: answering it links back, nothing to tick
  ctx.setDive(d.noteId ? d : { ...d, noteId: null });
  renderWriteLabel(); focusWriteCard();
}

// ---------- settings bits that live here ----------
function syncSettingsUI() {
  const s = ctx.settings();
  for (const b of document.querySelectorAll('[data-wall]')) b.classList.toggle('on', b.dataset.wall === (s.wallpaper || 'bloom'));
  for (const b of document.querySelectorAll('[data-look]')) b.classList.toggle('on', b.dataset.look === (s.appearance || 'auto'));
}

// ---------- the Anki block: the month, your threads, what's due ----------
let mY = new Date().getFullYear(), mM = new Date().getMonth();
const LV_LIGHT = ['', '#cfe9c9', '#9fd696', '#5fbf5a', '#2f9e43'];
const LV_DARK = ['', '#1f4a2a', '#2c6b3a', '#3f9a4f', '#5fcf6a'];

function streak(stats) {
  let n = 0, t = startOfDay(Date.now());
  if (!stats.get(dayKey(t))) t -= DAY; // today can still be empty without breaking the streak
  while (stats.get(dayKey(t))) { n++; t -= DAY; }
  return n;
}

function renderAnki() {
  if (!$('akGrid')) return;
  const stats = dayStats(), dk = isDarkHome(), LV = dk ? LV_DARK : LV_LIGHT, today = startOfDay(Date.now());
  $('mLabel').textContent = new Date(mY, mM, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const g = $('akGrid'); g.innerHTML = '';
  const lead = new Date(mY, mM, 1).getDay(), days = new Date(mY, mM + 1, 0).getDate();
  for (let i = 0; i < lead; i++) g.append(el('span'));
  let thought = 0;
  for (let d = 1; d <= days; d++) {
    const t = new Date(mY, mM, d).getTime(), s = stats.get(dayKey(t));
    const c = el('button', 'ak-d'); c.append(el('b', null, String(d)));
    if (t > today) c.classList.add('fut');
    else if (s) { thought++; c.style.background = LV[s.lv]; if (s.lv >= 3) c.classList.add('deep'); }
    if (t === today) c.classList.add('today');
    c.setAttribute('aria-label', dayCaption(t, s));
    c.onclick = () => { $('akCap').textContent = dayCaption(t, s); if (s?.list?.length) ctx.openSheet(s.list[0]); };
    g.append(c);
  }
  const total = ctx.notes().length, st = streak(stats);
  $('akStats').innerHTML = '';
  for (const [n, l] of [[thought, `day${thought === 1 ? '' : 's'} thought this month`], [st, `day streak`], [total, `note${total === 1 ? '' : 's'} kept`]]) {
    const sp = el('span'); sp.append(el('b', null, String(n)), document.createTextNode(' ' + l)); $('akStats').append(sp);
  }
  // threads, Anki deck style
  const rows = $('akRows'); rows.innerHTML = '';
  const list = threads();
  if (!list.length) rows.append(el('p', 'ak-empty', 'Write your first thought and Loom will start sorting it into threads here.'));
  for (const t of list) {
    const rev = t.notes.filter(n => isRemember(n) && n.due && n.due <= Date.now()).length;
    const ask = t.notes.concat(repliesTo(t.notes)).filter(askOpen).length; // Loom's questions still waiting for you
    const todo = t.notes.reduce((x, n) => x + (n.todos || []).filter(q => !q.done).length + (n.type === 'todo' && !n.done && !(n.todos || []).length ? 1 : 0), 0);
    const r = el('button', 'ak-row');
    const nm = el('span', 'ak-nm'); nm.append(el('span', 'ak-title', t.title), el('span', 'ak-sub', `${t.kind || 'Area'} · ${t.notes.length} note${t.notes.length > 1 ? 's' : ''}`));
    r.append(nm);
    for (const [v, cls] of [[rev, 'r'], [ask, 'q'], [todo, 't']]) r.append(el('span', 'ak-c ' + (v ? cls : 'z'), String(v)));
    r.onclick = () => openThread(t.key);
    rows.append(r);
  }
  const d = due().length;
  $('akReview').textContent = d ? `Review ${d}` : 'Nothing to review';
  $('akReview').classList.toggle('dim', !d);
}

function openThread(key) {
  const t = threads().find(x => x.key === key); if (!t) return;
  const body = $('threadBody'); body.innerHTML = '';
  body.append(threadCard(t));
  const conv = exchanges(new Set(t.notes.concat(repliesTo(t.notes)).map(n => n.id)));
  if (conv.length) {
    const wrap = el('div', 'thr-convo'); wrap.append(el('p', 'thc-wl', 'Loom asks'));
    const box = el('div', 'ms-list'); renderConvo(box, conv, { interactive: false });
    for (const b of box.querySelectorAll('.bub-in.open')) {
      b.tabIndex = 0; b.onclick = () => { const x = conv.find(y => y.text === b.textContent); if (!x) return; $('threadSheet').classList.add('hidden'); freeWrite = false; replyTarget = { noteId: x.noteId, idx: x.idx, text: x.text }; renderMsgs().then(() => { $('msgs').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('msInput').focus({ preventScroll: true }); }); };
    }
    wrap.append(box); body.append(wrap);
  }
  const list = el('div', 'thr-notes');
  list.append(el('p', 'thc-wl', 'Notes'));
  for (const n of t.notes) {
    const b = el('button', 'thr-note');
    b.append(el('span', 'thr-when', new Date(n.created).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })),
      el('span', 'thr-text', ((n.text || '').replace(/\s+/g, ' ').trim() || (n.status === 'pending' ? 'Loom is reading this…' : 'A handwritten note')).slice(0, 160)));
    b.onclick = () => { $('threadSheet').classList.add('hidden'); ctx.openSheet(n); };
    list.append(b);
  }
  body.append(list);
  $('threadSheet').classList.remove('hidden');
}


// ---------- Loom asks: an iMessage-style conversation. Loom's questions on the left, your replies on the right ----------
let gapDoc = null;      // the "gap in your thinking" question, if any
let replyTarget = null; // { noteId, idx, text, auto? } the bubble you're replying to
let freeWrite = false;   // you closed the quote: the bar writes a new thought instead

const msgStamp = t => {
  const d = startOfDay(t), today = startOfDay(Date.now());
  const time = new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (d === today) return `Today ${time}`;
  if (d === today - DAY) return `Yesterday ${time}`;
  if (today - d < 6 * DAY) return `${new Date(t).toLocaleDateString(undefined, { weekday: 'long' })} ${time}`;
  return `${new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} at ${time}`;
};
const replyText = r => (r.text || '').replace(/\s+/g, ' ').trim() || (r.status === 'pending' ? 'Handwritten reply' : 'A handwritten reply');

// Every question Loom has asked, oldest first, with your reply if you gave one.
function exchanges(only) {
  const all = ctx.notes(), byId = new Map(all.map(n => [n.id, n]));
  const out = [];
  for (const n of all) {
    if (n.status !== 'done' || !n.ask || (only && !only.has(n.id))) continue;
    out.push({ noteId: n.id, idx: -3, n, text: n.ask, at: n.askedAt || n.created + 60e3, reply: byId.get(n.askReply), skipped: !!n.askSkipped, about: n.source || n.cluster || '' });
  }
  // Loom's pointers when you were stuck, and where each finished thread landed
  for (const n of all) {
    if (only && !only.has(n.id)) continue;
    const root = n.root ? byId.get(n.root) : n;
    if (n.help?.length) out.push({ kind: 'help', n, help: n.help, at: n.helpAt || n.created + 61e3, about: root?.source || n.cluster || '' });
    if (n.landed) out.push({ kind: 'landed', n, text: n.landed, at: n.landedAt || n.created });
  }
  if (!only && gapDoc?.question) out.push({ noteId: gapDoc.ids?.[0] || null, idx: -1, gap: true, text: gapDoc.question, at: gapDoc.at || 0, reply: byId.get(gapDoc.replyId), skipped: !!gapDoc.done && !gapDoc.replyId, about: 'across your notes' });
  return out.sort((a, b) => a.at - b.at);
}
const isOpen = x => !x.kind && !x.reply && !x.skipped && Date.now() - x.at < ASK_TTL;
export function openAskCount(notes) { return notes.filter(askOpen).length; }

function renderConvo(box, list, { typing = false, interactive = true } = {}) {
  box.innerHTML = '';
  let last = 0;
  const target = replyTarget && !replyTarget.auto && list.find(x => x.noteId === replyTarget.noteId && x.idx === replyTarget.idx);
  list.forEach((x, i) => {
    if (x.at - last > 45 * 60e3) box.append(el('p', 'ms-ts', msgStamp(x.at)));
    last = x.reply ? x.reply.created : x.at;
    if (x.kind === 'landed') {
      const p = el('button', 'ms-landed'); p.append(el('b', null, 'Saved to your note'), el('span', null, `\u201c${x.text}\u201d`));
      p.onclick = () => ctx.openSheet(x.n); box.append(p); return;
    }
    if (x.kind === 'help') {
      const b = el('div', 'bub-in help'); b.append(el('p', 'help-h', 'A few places to start'));
      const ul = el('ul'); for (const h of x.help) ul.append(el('li', null, h)); b.append(ul);
      box.append(b); return;
    }
    const ctxLine = el('button', 'ms-ctx', x.gap ? 'Looking across your notes' : `On your note${x.about ? ' · ' + x.about : ''}`);
    if (x.n) ctxLine.onclick = () => ctx.openSheet(x.n); else ctxLine.disabled = true;
    box.append(ctxLine);
    const b = el('button', 'bub-in' + (isOpen(x) ? ' open' : '') + (target === x ? ' sel' : ''), x.text);
    if (interactive && isOpen(x)) b.onclick = () => { freeWrite = false; replyTarget = { noteId: x.noteId, idx: x.idx, text: x.text }; renderMsgs(); $('msInput')?.focus({ preventScroll: true }); };
    else b.tabIndex = -1;
    box.append(b);
    if (x.reply) {
      const r = el('button', 'bub-out', replyText(x.reply).slice(0, 260));
      r.onclick = () => ctx.openSheet(x.reply);
      box.append(r);
      const nextIsMine = list.slice(i + 1).some(y => y.reply);
      if (!nextIsMine) box.append(el('p', 'ms-read', x.reply.status === 'pending' ? 'Delivered' : 'Read'));
    } else if (x.skipped) box.append(el('p', 'ms-read left', 'Not now'));
  });
  if (typing) { const t = el('div', 'bub-in typing'); t.append(el('i'), el('i'), el('i')); box.append(t); }
}

async function renderMsgs() {
  const box = $('msList'); if (!box) return;
  gapDoc = await ctx.db.get('gap').catch(() => null);
  const all = exchanges();
  const pending = ctx.notes().some(n => n.status === 'pending');
  const open = all.filter(isOpen);
  // the conversation on the front page: anything still open, plus what you answered in the last few days
  const openShown = new Set(open.slice(-3));
  // The front page is for what needs you now. The full back-and-forth lives in each thread and note.
  const justNow = x => x.reply && Date.now() - x.reply.created < 30 * 60e3;
  const lately = x => x.kind && Date.now() - x.at < 2 * DAY;
  let shown = all.filter(x => openShown.has(x) || justNow(x) || lately(x)).slice(-6);
  if (replyTarget && !open.some(x => x.noteId === replyTarget.noteId && x.idx === replyTarget.idx)) replyTarget = null;
  if (freeWrite) replyTarget = null;
  else if (!replyTarget || replyTarget.auto) {
    // mid-conversation (Loom just asked), typing answers it; otherwise you tap the question you want, and typing writes a new thought
    const x = open[open.length - 1];
    replyTarget = x && Date.now() - x.at < 30 * 60e3 ? { noteId: x.noteId, idx: x.idx, text: x.text, auto: true } : null;
  }
  renderConvo(box, shown, { typing: pending });
  if (!shown.length && !pending) {
    box.append(el('p', 'ms-ts', 'Loom'));
    box.append(el('div', 'bub-in', all.length ? 'You’re all caught up.' : 'Write a thought, by hand or typed. I’ll sort it, and now and then come back with a question, or a place to start when you’re stuck.'));
  }
  const nOpen = openShown.size;
  $('msSub').textContent = pending ? 'Reading your note\u2026' : nOpen ? `${nOpen === 1 ? 'One question' : `${nOpen} questions`} for you` : 'All caught up';
  $('msAv').classList.toggle('dot', open.length > 0);
  // the reply bar
  const q = $('msQuote');
  q.hidden = !replyTarget;
  if (replyTarget) $('msQuoteText').textContent = replyTarget.text;
  $('msInput').placeholder = replyTarget ? 'Reply to Loom' : open.length ? 'Write a thought, or tap a question' : 'Write a thought';
  sizeInput();
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}

function sizeInput() { const t = $('msInput'); t.style.height = 'auto'; t.style.height = Math.min(140, t.scrollHeight) + 'px'; $('msSend').classList.toggle('on', !!t.value.trim()); }

async function sendReply() {
  const t = $('msInput'), text = t.value.trim(); if (!text) return;
  t.value = ''; sizeInput();
  if (replyTarget) ctx.setDive({ noteId: replyTarget.noteId, idx: replyTarget.idx, text: replyTarget.text }); else ctx.setDive(null);
  replyTarget = null; freeWrite = false;
  try { await ctx.addTextNote(text); }
  catch (e) { t.value = text; sizeInput(); ctx.toast(`couldn't send · ${ctx.saveError(e)}`, 5000); }
  renderMsgs();
}

async function skipTarget() {
  const r = replyTarget; if (!r) return;
  replyTarget = null;
  if (r.idx === -1) { const g = await ctx.db.get('gap').catch(() => null); if (g) await ctx.db.set('gap', { ...g, done: true }); }
  else { const n = ctx.notes().find(m => m.id === r.noteId); if (n) { n.askSkipped = Date.now(); await ctx.db.putNote(n).catch(() => {}); } }
  refresh();
}

// From a notification: jump to that question, ready to reply.
export function replyTo(noteId) {
  const n = ctx?.notes().find(m => m.id === noteId); if (!n) return;
  if (!askOpen(n)) { renderMsgs().then(() => $('msgs').scrollIntoView({ behavior: 'smooth', block: 'start' })); return; }
  freeWrite = false; replyTarget = { noteId, idx: -3, text: n.ask };
  renderMsgs().then(() => { $('msgs').scrollIntoView({ behavior: 'smooth', block: 'start' }); setTimeout(() => $('msInput').focus({ preventScroll: true }), 350); });
}

function initMsgs() {
  const t = $('msInput');
  t.addEventListener('input', sizeInput);
  t.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendReply(); } });
  $('msSend').onclick = sendReply;
  $('msPen').onclick = () => { if (replyTarget) ctx.setDive({ noteId: replyTarget.noteId, idx: replyTarget.idx, text: replyTarget.text }); else ctx.setDive(null); ctx.showWrite(); };
  $('msSkip').onclick = skipTarget;
  $('msQuoteX').onclick = () => { freeWrite = true; renderMsgs(); };
}

// ---------- weather (the standalone version only: inside Claude the page can't reach outside data) ----------
const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Fog', 51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle', 61: 'Rain', 63: 'Rain', 65: 'Heavy rain', 71: 'Snow', 73: 'Snow', 75: 'Heavy snow', 80: 'Showers', 81: 'Showers', 82: 'Showers', 95: 'Thunder' };
async function loadWeather() {
  if (window.claude || !navigator.geolocation) return;
  try {
    const cached = JSON.parse(localStorage.getItem('loomWeather') || 'null');
    if (cached && Date.now() - cached.at < 30 * 60e3) return showWeather(cached);
  } catch {}
  navigator.geolocation.getCurrentPosition(async pos => {
    try {
      const lat = pos.coords.latitude.toFixed(2), lon = pos.coords.longitude.toFixed(2);
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`);
      const j = await r.json();
      const w = { at: Date.now(), temp: Math.round(j.current.temperature_2m), code: j.current.weather_code };
      try { localStorage.setItem('loomWeather', JSON.stringify(w)); } catch {}
      showWeather(w);
    } catch {}
  }, () => {}, { maximumAge: 30 * 60e3, timeout: 8000 });
}
function showWeather(w) { $('hWeather').textContent = `${w.temp}° · ${WMO[w.code] || ''}`; $('hWeather').hidden = false; }

// ---------- public ----------
export function refresh() {
  if (!ctx) return;
  const d = new Date();
  $('hDay').textContent = d.toLocaleDateString(undefined, { weekday: 'long' });
  $('hDate').textContent = d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  renderAnki(); renderMsgs();
}

export function refreshPanels() { if (ctx) { Promise.all([loadLibrary(), loadGoals()]).then(() => { renderAnki(); renderMsgs(); }); renderHard(); } }
export async function reloadWall() { if (!ctx) return; if ((ctx.settings().wallpaper || 'bloom') === 'image') await loadWallImage(); paintWall(); syncSettingsUI(); renderAnki(); }

export function onResize() { if (ctx) { paintWall(); } }
export function onTheme() { if (ctx) { miniCache.clear(); paintWall(); renderAnki(); } }

export async function initHome(c) {
  ctx = c;
  $('openCanvas').onclick = () => { ctx.setDive(null); ctx.showWrite(); };
  initMsgs();
  $('akReview').onclick = startReps;
  $('mPrev').onclick = () => { mM--; if (mM < 0) { mM = 11; mY--; } renderAnki(); };
  $('mNext').onclick = () => { mM++; if (mM > 11) { mM = 0; mY++; } renderAnki(); };
  for (const id of ['threadSheet', 'agendaSheet']) $(id).addEventListener('click', e => { if (e.target.id === id) { $(id).classList.add('hidden'); refresh(); } });
  addEventListener('keydown', e => { if (e.key === 'Escape') for (const id of ['threadSheet', 'agendaSheet']) $(id).classList.add('hidden'); });
  for (const b of document.querySelectorAll('#agSeg [data-a]')) b.onclick = () => { agTab = b.dataset.a; renderAgenda(); };
  $('tbReps').onclick = startReps;
  $('repClose').onclick = closeReps;
  $('tbHome').onclick = () => ctx.showHome();
  $('tbPen').onclick = () => ctx.showWrite();
  $('tbWeb').onclick = () => ctx.showWeb();
  $('tbSettings').onclick = () => ctx.openSettings();
  for (const b of document.querySelectorAll('[data-wall]')) b.onclick = async () => {
    if (b.dataset.wall === 'image' && !wallImg) { $('wallFile').click(); return; }
    await ctx.saveSettings({ wallpaper: b.dataset.wall }); paintWall(); syncSettingsUI();
  };
  $('wallFile').onchange = e => { const f = e.target.files[0]; if (f) setWallFromFile(f).catch(() => ctx.toast('couldn\'t use that image')); e.target.value = ''; };
  for (const b of document.querySelectorAll('[data-look]')) b.onclick = async () => {
    await ctx.saveSettings({ appearance: b.dataset.look }); paintWall(); renderAnki(); syncSettingsUI(); ctx.onAppearance?.();
  };
  if ((ctx.settings().wallpaper || 'bloom') === 'image') await loadWallImage();
  paintWall(); syncSettingsUI();
  await Promise.all([loadLibrary(), loadGoals()]);
  refresh(); renderHard(); loadWeather();
}
