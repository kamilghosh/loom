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
let view = 'year';    // 'year' | 'month'
let focusArea = null; // area name the grid is filtered to
let wallImg = null;   // uploaded wallpaper (Image)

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
    c.fillStyle = dk ? '#1c1c1e' : '#e5e5ea'; c.fillRect(0, 0, W, H);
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

const shown = s => s && (!focusArea || s.areas[focusArea]);
// Calendar style: a glowing blue wall with a black grid (default), or plain glass.
const blueCal = () => (ctx.settings().calStyle || 'blue') === 'blue';
const SIL = '4,6,26'; // silhouette black for the blue wall
const inkRGB = () => blueCal() ? SIL : isDarkHome() ? '245,245,247' : '29,29,31';
const panelInk = () => isDarkHome() ? '245,245,247' : '29,29,31';

function sizeCanvas(cv, W, H) {
  const d = devicePixelRatio || 1;
  cv.width = Math.round(W * d); cv.height = Math.round(H * d);
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return x;
}

// Year: a woven tapestry. Each day is a band of thread in the color of what you thought about,
// thicker with more and deeper thinking. Knots: ideas you can now explain. Stitches: days you drew.
function drawTapestry(cv, stats) {
  const year = new Date().getFullYear(), jan1 = new Date(year, 0, 1), off = jan1.getDay();
  const W = Math.max(300, cv.parentElement.clientWidth), top = 16, cols = 53;
  const cw = W / cols, rh = Math.max(9, Math.min(18, cw * 1.25)), H = top + rh * 7 + 4;
  const x = sizeCanvas(cv, W, H), today = startOfDay(Date.now()), ink = inkRGB();
  x.font = '11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
  x.fillStyle = blueCal() ? 'rgba(225,232,255,.75)' : `rgba(${ink},.45)`;
  for (let m = 0; m < 12; m++) {
    const d = new Date(year, m, 1), idx = Math.round((d - jan1) / DAY) + off;
    x.fillText(MONTHS[m], Math.floor(idx / 7) * cw + 1, 11);
  }
  const blue = blueCal();
  if (blue) {
    x.strokeStyle = 'rgba(2,4,20,.62)'; x.lineWidth = 1.2;
    for (let c = 0; c <= cols; c++) { x.beginPath(); x.moveTo(c * cw + .5, top); x.lineTo(c * cw + .5, top + rh * 7); x.stroke(); }
    for (let r = 0; r <= 7; r++) { x.beginPath(); x.moveTo(0, top + r * rh + .5); x.lineTo(W, top + r * rh + .5); x.stroke(); }
  } else {
    x.strokeStyle = `rgba(${ink},.07)`; x.lineWidth = 1;
    for (let c = 0; c <= cols; c++) { x.beginPath(); x.moveTo(c * cw + .5, top); x.lineTo(c * cw + .5, top + rh * 7); x.stroke(); }
  }
  const cells = [];
  for (let t = jan1.getTime(), i = 0; new Date(t).getFullYear() === year; t = startOfDay(t + DAY * 1.5), i++) {
    const idx = i + off, col = Math.floor(idx / 7), row = idx % 7, X = col * cw, Y = top + row * rh;
    const s = stats.get(dayKey(t));
    cells.push({ X, Y, w: cw, h: rh, t, s });
    if (t > today) continue;
    if (!shown(s)) {
      if (!blue) {
        x.strokeStyle = `rgba(${ink},.1)`; x.lineWidth = 1;
        x.beginPath(); x.moveTo(X + 2, Y + rh / 2); x.lineTo(X + cw - 2, Y + rh / 2); x.stroke();
      }
    } else {
      const area = focusArea || s.top, rgb = blue ? SIL : area ? areaRGB(area) : '142,142,147';
      const k = 2 + Math.round(s.lv * 1.2), th = (rh - 2) / k, a = blue ? .55 + s.lv * .1 : .5 + s.lv * .12;
      x.lineCap = 'round';
      for (let j = 0; j < k; j++) {
        const y = Y + 1 + th * (j + .5), over = (j + col) % 2 === 0;
        x.strokeStyle = `rgba(${rgb},${a})`; x.lineWidth = Math.max(1.2, th * .78);
        x.beginPath(); x.moveTo(X + 1.5, y); x.quadraticCurveTo(X + cw / 2, y + (over ? -1 : 1), X + cw - 1.5, y); x.stroke();
      }
      const mark = blue ? '200,220,255' : ink;
      if (s.knot) { x.fillStyle = `rgba(${mark},.95)`; x.beginPath(); x.arc(X + cw / 2, Y + rh / 2, Math.max(1.4, cw / 7), 0, 6.283); x.fill(); }
      if (s.sketch) {
        x.strokeStyle = `rgba(${mark},.9)`; x.lineWidth = 1.1;
        x.beginPath(); x.moveTo(X + cw * .22, Y + rh * .72); x.lineTo(X + cw * .5, Y + rh * .28); x.lineTo(X + cw * .78, Y + rh * .72); x.stroke();
      }
    }
    if (t === today) { x.strokeStyle = blue ? '#ffffff' : '#0A84FF'; x.lineWidth = 1.5; x.beginPath(); x.roundRect(X + .75, Y + .75, cw - 1.5, rh - 1.5, 3); x.stroke(); }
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
    const list = focusArea ? s.list.filter(n => n.cluster === focusArea) : s.list, n = list[0];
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
      const list = c.s ? (focusArea ? c.s.list.filter(n => n.cluster === focusArea) : c.s.list) : [];
      if (list.length) ctx.openSheet(list[0]);
    });
  }
  $('calCard').classList.toggle('blue', blueCal());
  const stats = dayStats(), now = new Date(), year = now.getFullYear();
  gridCells = view === 'year' ? drawTapestry(cv, stats) : drawInkMonth(cv, stats);
  let count = 0; for (const [k, s] of stats) if (s.notes || s.reps) count++;
  $('yrLabel').textContent = view === 'year' ? String(year) : `${MONTHS[now.getMonth()]} ${year}`;
  $('dayCount').textContent = count ? `· ${count} day${count > 1 ? 's' : ''} of real thinking` : '';
  $('hLegend').innerHTML = '';
  for (const a of areaOrder()) {
    const b = el('span', 'lg'); const dot = el('i'); dot.style.background = `rgb(${areaRGB(a)})`; b.append(dot, document.createTextNode(a));
    $('hLegend').append(b);
  }
  if (view === 'year') { const k = el('span', 'lg s2', '• knot: an idea you can explain   ∧ stitch: a day you drew'); $('hLegend').append(k); }
  for (const b of document.querySelectorAll('#hSeg span')) b.classList.toggle('on', b.dataset.v === view);
  renderGarden();
}

// ---------- garden: each area is a plant ----------
let gardenHits = [];
const gardenStyle = () => ctx.settings().gardenStyle || 'plants';
function renderGarden() {
  for (const b of document.querySelectorAll('#gardenSeg span')) b.classList.toggle('on', b.dataset.g === gardenStyle());
  if (gardenStyle() === 'plan') return renderPlan();
  const cv = $('garden'); if (!cv) return;
  const W = Math.max(300, cv.parentElement.clientWidth), H = 220, ground = H - 34;
  const x = sizeCanvas(cv, W, H), ink = panelInk(), dk = isDarkHome();
  const byArea = new Map();
  for (const n of ctx.notes()) {
    if (n.status !== 'done' || !n.cluster) continue;
    const a = byArea.get(n.cluster) || { name: n.cluster, notes: [], last: 0 };
    a.notes.push(n); a.last = Math.max(a.last, n.created, ...(n.reps || []).map(r => r.at)); byArea.set(n.cluster, a);
  }
  const areas = areaOrder().map(n => byArea.get(n)).filter(Boolean).slice(0, 12);
  x.fillStyle = dk ? 'rgba(118,118,128,.16)' : 'rgba(120,100,70,.10)';
  x.beginPath(); x.roundRect(0, ground, W, H - ground, 10); x.fill();
  gardenHits = [];
  $('gardenNote').textContent = areas.length ? '· tap a plant to see its days' : '';
  if (!areas.length) {
    x.fillStyle = `rgba(${ink},.5)`; x.font = '14px -apple-system, BlinkMacSystemFont, system-ui, sans-serif'; x.textAlign = 'center';
    x.fillText('Your garden starts with your first sorted thought.', W / 2, ground / 2 + 10); x.textAlign = 'left';
    return;
  }
  const step = W / areas.length;
  areas.forEach((a, i) => {
    const cx = step * (i + .5), rgb = areaRGB(a.name), resting = Date.now() - a.last > 21 * DAY;
    const fade = resting ? .32 : 1, dim = focusArea && focusArea !== a.name ? .25 : 1;
    const notes = a.notes.slice(-36), hgt = Math.min(ground - 26, 26 + notes.length * 3.4);
    let q = 17 + i * 31; const R = () => { q = (q * 16807) % 2147483647; return (q - 1) / 2147483646; };
    x.globalAlpha = fade * dim;
    x.strokeStyle = `rgb(${rgb})`; x.lineWidth = 2.6; x.lineCap = 'round';
    const sway = (R() - .5) * 18;
    x.beginPath(); x.moveTo(cx, ground); x.bezierCurveTo(cx - 10 + sway, ground - hgt * .4, cx + 10 + sway, ground - hgt * .7, cx + sway * .5, ground - hgt); x.stroke();
    notes.forEach((n, k) => {
      const t = (k + 1) / (notes.length + 1), y = ground - hgt * t, side = k % 2 ? 1 : -1;
      const stemX = cx + sway * t * .6, len = 7 + Math.min(10, (n.text || '').length / 40);
      const rem = (n.type || 'remember') === 'remember';
      if (rem && (n.rung || 1) >= 3) {
        const big = n.rung >= 5 ? 1.4 : 1, fx = stemX + side * len, r0 = 4.2 * big;
        x.fillStyle = `rgba(${rgb},.95)`;
        for (let p = 0; p < 5; p++) { const an = p / 5 * 6.283 + R(); x.beginPath(); x.ellipse(fx + Math.cos(an) * r0, y + Math.sin(an) * r0, 3.4 * big, 2 * big, an, 0, 6.283); x.fill(); }
        x.fillStyle = dk ? '#fffbe8' : '#fff7e0'; x.beginPath(); x.arc(fx, y, 2.2 * big, 0, 6.283); x.fill();
      } else {
        x.fillStyle = `rgba(${rgb},${rem ? .7 : .45})`;
        x.beginPath(); x.ellipse(stemX + side * len * .55, y, len * .62, 3.2, side * .5, 0, 6.283); x.fill();
      }
    });
    x.globalAlpha = dim;
    x.fillStyle = `rgba(${ink},${resting ? .45 : .75})`; x.font = '12px -apple-system, BlinkMacSystemFont, system-ui, sans-serif'; x.textAlign = 'center';
    x.fillText(a.name + (resting ? ' · resting' : ''), cx, ground + 21); x.textAlign = 'left';
    x.globalAlpha = 1;
    gardenHits.push({ x0: cx - step / 2, x1: cx + step / 2, name: a.name });
  });
}

// ---------- garden as a planting plan (after hand-drawn garden plans) ----------
// Each area is a bed seen from above; each note is a colored-pencil plant symbol:
// rings for Remember notes (one ring per rung), hatched circles for thoughts, crosses for to-dos.
const hashSeed = str => { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) % 2147483646 + 1; };
const rng = seed => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const HAND = '"Caveat", "Bradley Hand", "Segoe Print", cursive';

// The whole sheet is planted. Curving paths cut it into beds; each area is a loose drift
// of fine colored-pencil marks that bleeds into its neighbours, as in hand-drawn planting plans.
function renderPlan() {
  const cv = $('garden'); if (!cv) return;
  const byArea = new Map();
  for (const n of ctx.notes()) {
    if (n.status !== 'done' || !n.cluster) continue;
    const a = byArea.get(n.cluster) || { name: n.cluster, notes: [], last: 0 };
    a.notes.push(n); a.last = Math.max(a.last, n.created, ...(n.reps || []).map(r => r.at)); byArea.set(n.cluster, a);
  }
  const areas = areaOrder().map(n => byArea.get(n)).filter(Boolean).slice(0, 12);
  const W = Math.max(300, cv.parentElement.clientWidth), H = Math.round(Math.max(260, Math.min(380, W * .5)));
  const x = sizeCanvas(cv, W, H), d = devicePixelRatio || 1, ink = '52,44,34';
  x.fillStyle = '#f6f1e6'; x.beginPath(); x.roundRect(0, 0, W, H, 12); x.fill();
  const grain = rng(3);
  for (let i = 0; i < W * H / 220; i++) { x.fillStyle = `rgba(120,100,70,${grain() * .045})`; x.fillRect(grain() * W, grain() * H, 1, 1); }
  gardenHits = [];
  $('gardenNote').textContent = areas.length ? '· tap a patch to see its days' : '';

  // Planting area: an irregular, lobed outline inset from the sheet.
  const m = 16, edge = new Path2D(), er = rng(11), pts = [];
  for (let i = 0; i < 12; i++) {
    const an = i / 12 * 6.283, k = .84 + er() * .16, rx = (W / 2 - m) * k, ry = (H / 2 - m) * k;
    const sq = v => Math.sign(v) * Math.pow(Math.abs(v), .7);
    pts.push([W / 2 + sq(Math.cos(an)) * rx, H / 2 + sq(Math.sin(an)) * ry]);
  }
  pts.forEach((pt, i) => { const nx = pts[(i + 1) % pts.length], mid = [(pt[0] + nx[0]) / 2, (pt[1] + nx[1]) / 2]; i ? edge.quadraticCurveTo(pt[0], pt[1], mid[0], mid[1]) : edge.moveTo(mid[0], mid[1]); });
  edge.closePath();
  const paths = [new Path2D(), new Path2D()];
  paths[0].moveTo(-10, H * .64); paths[0].bezierCurveTo(W * .3, H * .4, W * .62, H * .84, W + 10, H * .52);
  paths[1].moveTo(W * .6, -10); paths[1].bezierCurveTo(W * .52, H * .35, W * .74, H * .6, W * .66, H + 10);
  const PW = Math.max(11, W / 64);
  const onPath = (px, py) => { x.lineWidth = PW + 5; return paths.some(p => x.isPointInStroke(p, px * d, py * d)); };
  const inBed = (px, py) => x.isPointInPath(edge, px * d, py * d) && !onPath(px, py);

  if (!areas.length) {
    x.strokeStyle = `rgba(${ink},.5)`; x.lineWidth = 1; x.stroke(edge);
    x.font = `500 20px ${HAND}`; x.fillStyle = `rgba(${ink},.55)`; x.textAlign = 'center';
    x.fillText('your first patch appears with your first sorted thought', W / 2, H / 2 + 6); x.textAlign = 'left';
    return;
  }

  // Each area owns a patch sized by how much you've written there (weighted, with wavy borders),
  // and the marks in it follow that area's real mix of reps, thoughts and to-dos.
  const info = areas.map((a, i) => {
    const r0 = rng(hashSeed(a.name)), k = (i + .5) / areas.length, an = i * 2.39996 + r0() * .5, rad = Math.sqrt(k) * .42;
    const notes = a.notes.slice(-80);
    return {
      a, cx: W / 2 + Math.cos(an) * rad * (W - 2 * m), cy: H / 2 + Math.sin(an) * rad * (H - 2 * m),
      w: Math.sqrt(Math.max(1, a.notes.length)), notes, col: areaRGB(a.name),
      resting: Date.now() - a.last > 21 * DAY, dim: focusArea && focusArea !== a.name ? .2 : 1,
      phase: r0() * 6.283, sx: 0, sy: 0, cnt: 0,
    };
  });
  const S = Math.max(8, Math.min(11, W / 70)), jr = rng(7);
  let idx = 0;
  for (let gy = m; gy < H - m; gy += S * .9) {
    for (let gx = m + ((gy / S) % 2) * S / 2; gx < W - m; gx += S) {
      idx++;
      const px = gx + (jr() - .5) * S * .7, py = gy + (jr() - .5) * S * .7;
      if (!inBed(px, py)) continue;
      let best = null, bd = Infinity;
      for (const t of info) {
        const wob = Math.sin(px * .045 + t.phase) * 14 + Math.sin(py * .06 + t.phase * 2) * 12 + Math.sin((px - py) * .03 + t.phase) * 10;
        const dd = (Math.hypot(px - t.cx, py - t.cy) + wob) / t.w;
        if (dd < bd) { bd = dd; best = t; }
      }
      const t = best; t.sx += px; t.sy += py; t.cnt++;
      const r = rng(idx * 7919 + 13), n = t.notes[Math.floor(r() * t.notes.length)];
      const type = n.type || 'remember', rung = Math.min(5, n.rung || 1);
      const sz = type === 'remember' ? 1.8 + rung * .75 : type === 'thought' ? 2.2 + r() * 1.6 : 1.9;
      const al = (t.resting ? .32 : .8) * t.dim, col = t.col;
      x.lineCap = 'round'; x.lineWidth = .8;
      const pencil = (draw, k = 2, jit = .6) => { for (let j = 0; j < k; j++) { x.save(); x.translate((r() - .5) * jit, (r() - .5) * jit); x.strokeStyle = `rgba(${col},${al})`; draw(); x.restore(); } };
      if (type === 'remember') {
        for (let ring = 0; ring < Math.min(3, rung); ring++) { const rad = sz * (1 - ring * .32), rot = r() * 3; pencil(() => { x.beginPath(); x.ellipse(px, py, rad, rad * .88, rot, 0, 6.283); x.stroke(); }); }
        if (rung >= 4) { x.fillStyle = `rgba(${col},${al})`; x.beginPath(); x.arc(px, py, 1, 0, 6.283); x.fill(); }
      } else if (type === 'thought') {
        x.fillStyle = `rgba(${col},${al * .4})`; x.beginPath(); x.ellipse(px, py, sz, sz * .85, r() * 3, 0, 6.283); x.fill();
        pencil(() => { x.beginPath(); x.ellipse(px, py, sz, sz * .85, 0, 0, 6.283); x.stroke(); }, 1, .5);
      } else {
        pencil(() => { x.beginPath(); x.moveTo(px - sz, py - sz); x.lineTo(px + sz, py + sz); x.moveTo(px + sz, py - sz); x.lineTo(px - sz, py + sz); x.stroke(); }, 1, .4);
      }
    }
  }
  for (const t of info) if (t.cnt) gardenHits.push({ cx: t.sx / t.cnt, cy: t.sy / t.cnt, r: Math.sqrt(t.cnt) * S * .7, name: t.a.name, col: t.col, resting: t.resting, dim: t.dim });

  // Ink: the planting edge and both edges of each path, drawn lightly twice like a pen sketch.
  const rr = rng(21);
  for (let k = 0; k < 2; k++) {
    x.save(); x.translate((rr() - .5) * 1, (rr() - .5) * 1);
    x.strokeStyle = `rgba(${ink},.55)`; x.lineWidth = .9; x.stroke(edge);
    for (const p of paths) {
      x.save(); x.clip(edge);
      x.lineWidth = PW + 1.8; x.strokeStyle = `rgba(${ink},.5)`; x.stroke(p);
      x.lineWidth = PW; x.strokeStyle = '#f6f1e6'; x.stroke(p);
      x.restore();
    }
    x.restore();
  }
  // Gravel: a few dots along the paths.
  x.save(); x.clip(edge); x.fillStyle = `rgba(${ink},.18)`;
  const gr = rng(5);
  for (let i = 0; i < 220; i++) { const px = gr() * W, py = gr() * H; x.lineWidth = PW - 4; if (paths.some(p => x.isPointInStroke(p, px * d, py * d))) { x.beginPath(); x.arc(px, py, .7, 0, 6.283); x.fill(); } }
  x.restore();

  // Handwritten labels on a scrap of paper at the heart of each patch, nudged apart.
  x.font = `700 16px ${HAND}`;
  const boxes = [];
  for (const h of gardenHits.sort((p, q) => q.r - p.r)) {
    const label = h.name + (h.resting ? ' (resting)' : ''), tw = x.measureText(label).width + 10, th = 18;
    let lx = Math.min(W - tw - 6, Math.max(6, h.cx - tw / 2)), ly = Math.min(H - 26, Math.max(6, h.cy - th / 2));
    for (let k = 0; k < 12 && boxes.some(b => lx < b[0] + b[2] && lx + tw > b[0] && ly < b[1] + b[3] && ly + th > b[1]); k++) ly += (k % 2 ? -1 : 1) * (k + 1) * 10;
    boxes.push([lx, ly, tw, th]);
    x.globalAlpha = h.dim;
    x.fillStyle = 'rgba(246,241,230,.88)'; x.beginPath(); x.roundRect(lx, ly, tw, th, 5); x.fill();
    x.fillStyle = `rgba(${h.col},${h.resting ? .55 : 1})`; x.fillText(label, lx + 5, ly + 14);
    x.globalAlpha = 1;
  }
  x.font = `600 18px ${HAND}`; x.fillStyle = `rgba(${ink},.75)`;
  const now = new Date();
  x.fillText(`planting plan · ${MONTHS[now.getMonth()]} ${now.getFullYear()}`, 14, H - 10);
}

// ---------- threads in development ----------
function when(t) {
  const days = Math.round((startOfDay(t) - startOfDay(Date.now())) / DAY);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

function ring(rgb, f) {
  const R = 11, C = 2 * Math.PI * R;
  return `<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="${R}" fill="none" stroke="rgba(${rgb},.25)" stroke-width="4"/><circle cx="15" cy="15" r="${R}" fill="none" stroke="rgb(${rgb})" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(C * Math.max(.04, f)).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 15 15)"/></svg>`;
}

function renderThreads() {
  const box = $('hThreads'); box.innerHTML = '';
  const byArea = new Map();
  for (const n of ctx.notes()) {
    if (n.status !== 'done' || !n.cluster) continue;
    const a = byArea.get(n.cluster) || { name: n.cluster, notes: [], last: 0 };
    a.notes.push(n); a.last = Math.max(a.last, n.created, ...(n.reps || []).map(r => r.at)); byArea.set(n.cluster, a);
  }
  const areas = [...byArea.values()].sort((a, b) => b.last - a.last).slice(0, 6);
  if (!areas.length) {
    box.append(el('p', 's2 empty', 'Your areas show up here as your thoughts gather. Write a few and Loom will sort them.'));
    return;
  }
  for (const a of areas) {
    const rgb = areaRGB(a.name);
    const rem = a.notes.filter(isRemember);
    const avg = rem.length ? rem.reduce((t, n) => t + (n.rung || 1), 0) / rem.length : 0;
    const next = rem.reduce((m, n) => (n.due || Infinity) < (m?.due || Infinity) ? n : m, null);
    const row = el('button', 'th-row' + (focusArea === a.name ? ' on' : ''));
    row.innerHTML = ring(rgb, avg / 5);
    const mid = el('span', 'th-mid');
    mid.append(el('span', 'th-name', a.name));
    let status = rem.length ? 'Nothing due' : 'No reps here', late = false;
    if (next?.due) {
      const r = RUNGS[(next.rung || 1) - 1];
      late = next.due <= Date.now();
      status = late ? (startOfDay(next.due) < startOfDay(Date.now()) ? `${r} overdue ${when(next.due).replace(' ago', '')}` : `${r} due now`) : `${r} due ${when(next.due)}`;
    }
    const st = el('span', late ? 'th-st late' : 'th-st s2', status);
    const meta = el('span', 'th-meta s2', ` · ${a.notes.length} thought${a.notes.length > 1 ? 's' : ''}`);
    const line = el('span', 'th-line'); line.append(st, meta);
    mid.append(line);
    row.append(mid);
    const open = el('span', 'th-open s2'); open.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    open.title = 'Open in the web';
    open.onclick = e => { e.stopPropagation(); ctx.showWeb(a.name); };
    row.append(open);
    row.onclick = () => { focusArea = focusArea === a.name ? null : a.name; renderGrid(); renderThreads(); };
    box.append(row);
  }
}

// ---------- reps ----------
const isRemember = n => n.status === 'done' && (n.type || 'remember') === 'remember';
const due = () => ctx.notes().filter(n => isRemember(n) && (n.due || Infinity) <= Date.now()).sort((a, b) => a.due - b.due);

function renderRepsCard() {
  const d = due().length, any = ctx.notes().some(isRemember);
  $('repCount').textContent = d ? `${d} waiting` : 'All caught up';
  $('repTime').textContent = d ? ` · about ${Math.max(2, d * 2)} min` : '';
  $('repStart').textContent = d ? 'Start reps' : 'Practice early';
  $('repStart').hidden = !d && !any;
  $('tbReps').dataset.badge = d ? String(d) : '';
}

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

function renderTodos() {
  const box = $('todoBody'); box.innerHTML = '';
  const items = todoItems();
  if (!items.length) { box.append(el('p', 's2 empty', 'Clear actions from your notes land here.')); return; }
  for (const it of items.slice(0, 8)) {
    const row = el('div', 'hard-row todo-row');
    const ck = el('button', 'ck' + (it.done ? ' on' : '')); ck.setAttribute('aria-label', it.done ? 'Mark not done' : 'Mark done');
    ck.innerHTML = it.done ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>' : '';
    ck.onclick = async () => {
      it.set(!it.done);
      try { await ctx.db.putNote(it.n); } catch (e) { ctx.toast(`couldn't save · ${ctx.saveError(e)}`); }
      renderTodos();
    };
    const t = el('span', 'hard-text' + (it.done ? ' done' : ''), it.text);
    t.onclick = () => ctx.openSheet(it.n);
    row.append(ck, t); box.append(row);
  }
  if (items.length > 8) box.append(el('p', 's2 more', `${items.length - 8} more`));
}

// ---------- gap in your thinking ----------
async function renderGap() {
  const g = await ctx.db.get('gap').catch(() => null);
  const box = $('gapBody'); box.innerHTML = '';
  const enough = ctx.notes().filter(n => n.status === 'done').length >= 3;
  if (g?.question) {
    box.append(el('p', 'gap-q', g.question));
    const src = el('button', 'gap-src s2', `${g.about || 'From your notes'} · ${new Date(g.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);
    const first = ctx.notes().find(n => n.id === g.ids?.[0]);
    if (first) src.onclick = () => ctx.openSheet(first);
    box.append(src);
  } else {
    box.append(el('p', 'gap-q s2', enough ? 'Loom can read across your notes and ask about something you keep circling.' : 'Once you have a few thoughts, Loom will look across them for a gap.'));
  }
  $('gapFind').hidden = !enough;
  $('gapFind').textContent = g?.question ? 'Find another' : 'Find a gap';
}

async function runGap() {
  const b = $('gapFind'); b.disabled = true; b.textContent = 'Looking…';
  try {
    const out = await findGap(ctx.apiKey(), ctx.notes());
    if (out.question) await ctx.db.set('gap', { ...out, at: Date.now() });
  } catch (e) { ctx.toast(repErrorCopy(e).toLowerCase()); }
  b.disabled = false; renderGap();
}

// ---------- today's hard thing ----------
async function renderHard() {
  const h = await ctx.db.get('hard').catch(() => null);
  const box = $('hardBody'); box.innerHTML = '';
  if (h && h.day === todayKey() && h.text) {
    const row = el('div', 'hard-row');
    const ck = el('button', 'ck' + (h.done ? ' on' : '')); ck.setAttribute('aria-label', h.done ? 'Mark not done' : 'Mark done');
    ck.innerHTML = h.done ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>' : '';
    ck.onclick = async () => { await ctx.db.set('hard', { ...h, done: !h.done }); renderHard(); };
    const t = el('span', 'hard-text' + (h.done ? ' done' : ''), h.text);
    t.onclick = async () => { await ctx.db.set('hard', { day: '' }); renderHard(); };
    t.title = 'Tap to change';
    row.append(ck, t); box.append(row);
  } else {
    const inp = el('input', 'hard-in'); inp.placeholder = 'Set one hard thing for today'; inp.id = 'hardInput';
    inp.onkeydown = async e => {
      if (e.key === 'Enter' && inp.value.trim()) { await ctx.db.set('hard', { day: todayKey(), text: inp.value.trim(), done: false }); renderHard(); }
    };
    box.append(inp);
  }
}

// ---------- quick thought ----------
function renderSource() {
  const src = ctx.settings().source || '';
  $('srcChip').hidden = !src;
  $('srcName').textContent = src;
  $('srcAdd').hidden = !!src;
}

function autosize(t) { t.style.height = 'auto'; t.style.height = Math.min(160, t.scrollHeight) + 'px'; }

async function keepThought() {
  const t = $('qt'), v = t.value.trim();
  if (!v) { $('qtErr').textContent = 'Write something first.'; return; }
  $('qtErr').textContent = '';
  try { await ctx.addTextNote(v); }
  catch (e) { console.error(e); $('qtErr').textContent = `Couldn't save: ${ctx.saveError(e)}. Your text is still here.`; return; }
  t.value = ''; autosize(t);
  refresh();
}

// ---------- settings bits that live here ----------
function syncSettingsUI() {
  const s = ctx.settings();
  for (const b of document.querySelectorAll('[data-wall]')) b.classList.toggle('on', b.dataset.wall === (s.wallpaper || 'bloom'));
  for (const b of document.querySelectorAll('[data-look]')) b.classList.toggle('on', b.dataset.look === (s.appearance || 'auto'));
  for (const b of document.querySelectorAll('[data-cal]')) b.classList.toggle('on', b.dataset.cal === (s.calStyle || 'blue'));
}

// ---------- public ----------
export function refresh() {
  if (!ctx) return;
  const d = new Date();
  $('hDate').textContent = d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  renderGrid(); renderThreads(); renderRepsCard(); renderSource(); renderTodos();
}

export function refreshPanels() { if (ctx) { renderGap(); renderHard(); } }
export async function reloadWall() { if (!ctx) return; if ((ctx.settings().wallpaper || 'bloom') === 'image') await loadWallImage(); paintWall(); syncSettingsUI(); renderGrid(); }

export function onResize() { if (ctx) { paintWall(); renderGrid(); } }
export function onTheme() { if (ctx) { miniCache.clear(); paintWall(); renderGrid(); renderThreads(); } }

export async function initHome(c) {
  ctx = c;
  for (const b of document.querySelectorAll('#hSeg span')) b.onclick = () => { view = b.dataset.v; renderGrid(); };
  $('garden').addEventListener('click', e => {
    const r = $('garden').getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const gx = $('garden').getContext('2d'), d = devicePixelRatio || 1;
    const hit = gardenStyle() === 'plan'
      ? gardenHits.map(h => ({ h, dd: Math.hypot(h.cx - px, h.cy - py) / h.r })).filter(o => o.dd < 1.2).sort((p, q) => p.dd - q.dd)[0]?.h
      : gardenHits.find(h => px >= h.x0 && px < h.x1);
    if (hit) { focusArea = focusArea === hit.name ? null : hit.name; renderGrid(); renderThreads(); }
  });
  $('repStart').onclick = startReps;
  $('tbReps').onclick = startReps;
  $('repClose').onclick = closeReps;
  $('gapFind').onclick = runGap;
  const qt = $('qt');
  qt.oninput = () => { $('qtErr').textContent = ''; autosize(qt); };
  qt.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); keepThought(); } };
  $('qtSend').onclick = keepThought;
  $('qtPen').onclick = () => ctx.showWrite();
  $('srcAdd').onclick = () => { $('srcAdd').hidden = true; $('srcEdit').hidden = false; $('srcInput').value = ''; $('srcInput').focus(); };
  $('srcInput').onkeydown = async e => {
    if (e.key === 'Enter') { const v = $('srcInput').value.trim(); $('srcEdit').hidden = true; if (v) await ctx.saveSettings({ source: v }); renderSource(); }
    if (e.key === 'Escape') { $('srcEdit').hidden = true; renderSource(); }
  };
  $('srcInput').onblur = () => { setTimeout(() => { if (!$('srcEdit').hidden) { $('srcEdit').hidden = true; renderSource(); } }, 150); };
  $('srcClear').onclick = async () => { await ctx.saveSettings({ source: '' }); renderSource(); };
  $('tbHome').onclick = () => ctx.showHome();
  $('tbPen').onclick = () => ctx.showWrite();
  $('qtPen').title = 'Open the full page';
  $('tbWeb').onclick = () => ctx.showWeb();
  $('tbSettings').onclick = () => ctx.openSettings();
  for (const b of document.querySelectorAll('[data-wall]')) b.onclick = async () => {
    if (b.dataset.wall === 'image' && !wallImg) { $('wallFile').click(); return; }
    await ctx.saveSettings({ wallpaper: b.dataset.wall }); paintWall(); syncSettingsUI();
  };
  $('wallFile').onchange = e => { const f = e.target.files[0]; if (f) setWallFromFile(f).catch(() => ctx.toast('couldn\'t use that image')); e.target.value = ''; };
  for (const b of document.querySelectorAll('#gardenSeg span')) b.onclick = async () => {
    await ctx.saveSettings({ gardenStyle: b.dataset.g }); renderGarden();
  };
  document.fonts?.load?.('700 18px Caveat').then(() => { if (gardenStyle() === 'plan') renderGarden(); }).catch(() => {});
  for (const b of document.querySelectorAll('[data-cal]')) b.onclick = async () => {
    await ctx.saveSettings({ calStyle: b.dataset.cal }); miniCache.clear(); syncSettingsUI(); renderGrid();
  };
  for (const b of document.querySelectorAll('[data-look]')) b.onclick = async () => {
    await ctx.saveSettings({ appearance: b.dataset.look }); paintWall(); renderGrid(); syncSettingsUI(); ctx.onAppearance?.();
  };
  if ((ctx.settings().wallpaper || 'bloom') === 'image') await loadWallImage();
  paintWall(); syncSettingsUI(); refresh(); renderGap(); renderHard();
}
