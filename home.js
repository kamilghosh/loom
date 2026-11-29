// Home: the glass landing page (year grid, threads in development, quick thought,
// a gap in your thinking, today's hard thing) and the reps session.
import { RUNGS, repQuestion, repReflect, findGap } from './ai.js';
import { renderNote } from './ink.js';

const $ = id => document.getElementById(id);
const DAY = 864e5;
const AREA_RGB = ['48,209,88', '94,92,230', '255,159,10', '64,200,224', '255,55,95', '191,90,242', '172,142,104', '100,210,255'];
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
function dayStats() {
  const map = new Map();
  const bump = (t, area, w, kind) => {
    const k = dayKey(t); const s = map.get(k) || { notes: 0, reps: 0, score: 0, areas: {} };
    s[kind]++; s.score += w; if (area) s.areas[area] = (s.areas[area] || 0) + w; map.set(k, s);
  };
  for (const n of ctx.notes()) {
    bump(n.created, n.cluster, 1 + Math.min(2, (n.text || '').length / 400), 'notes');
    for (const r of n.reps || []) bump(r.at, n.cluster, .8 + Math.min(1.5, (r.a || '').length / 300), 'reps');
  }
  for (const s of map.values()) {
    s.top = Object.entries(s.areas).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    s.lv = s.score >= 6 ? 4 : s.score >= 3.5 ? 3 : s.score >= 1.8 ? 2 : 1;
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
  return `${label} · ${areas || 'unsorted'} · ${parts.join(', ')}`;
}

function cellColor(s) {
  if (!s) return null;
  if (focusArea && !s.areas[focusArea]) return null;
  const area = focusArea || s.top;
  return `rgba(${area ? areaRGB(area) : '142,142,147'},${.32 + s.lv * .17})`;
}

function renderGrid() {
  const box = $('hGrid'); box.innerHTML = '';
  const stats = dayStats(), now = new Date(), year = now.getFullYear();
  const today = startOfDay(Date.now());
  const empty = isDarkHome() ? 'rgba(118,118,128,.28)' : 'rgba(118,118,128,.16)';
  const hover = s => $('hHover').textContent = s;
  let count = 0;
  for (const s of stats.values()) if (s) count++;

  if (view === 'year') {
    const gap = 3, w = box.clientWidth || 600;
    const cell = Math.max(6, Math.min(16, Math.floor((w + gap) / 54) - gap));
    const g = el('div', 'yr');
    g.style.gridTemplateRows = `repeat(7, ${cell}px)`; g.style.gridAutoColumns = `${cell}px`; g.style.gap = `${gap}px`;
    const jan1 = new Date(year, 0, 1);
    for (let i = 0; i < jan1.getDay(); i++) g.append(el('span'));
    for (let t = jan1.getTime(); new Date(t).getFullYear() === year; t = startOfDay(t + DAY * 1.5)) {
      const c = el('div'), s = stats.get(dayKey(t)), col = cellColor(s);
      c.style.borderRadius = `${Math.max(2, cell / 4)}px`;
      c.style.background = col || (t <= today ? empty : 'transparent');
      if (t > today) c.style.outline = `.5px solid ${empty}`;
      if (t === today) c.style.outline = '1.5px solid #0A84FF';
      c.onmouseenter = c.onclick = () => hover(dayCaption(t, s));
      g.append(c);
    }
    box.append(g);
  } else {
    const g = el('div', 'mg');
    for (const w of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) g.append(el('span', 'mg-h', w));
    const first = new Date(year, now.getMonth(), 1);
    for (let i = 0; i < first.getDay(); i++) g.append(el('span'));
    for (let t = first.getTime(); new Date(t).getMonth() === now.getMonth(); t = startOfDay(t + DAY * 1.5)) {
      const s = stats.get(dayKey(t)), col = cellColor(s);
      const c = el('div', 'mg-d');
      c.style.background = col || empty;
      if (t === today) c.style.outline = '1.5px solid #0A84FF';
      c.append(el('span', 'mg-n', String(new Date(t).getDate())));
      if (s && col) c.append(el('span', 'mg-c', `${s.notes + s.reps}`));
      c.onmouseenter = c.onclick = () => hover(dayCaption(t, s));
      g.append(c);
    }
    box.append(g);
  }
  $('yrLabel').textContent = view === 'year' ? String(year) : `${MONTHS[now.getMonth()]} ${year}`;
  $('dayCount').textContent = count ? `· ${count} day${count > 1 ? 's' : ''} of real thinking` : '';
  $('hLegend').innerHTML = '';
  for (const a of areaOrder()) {
    const b = el('span', 'lg'); const dot = el('i'); dot.style.background = `rgb(${areaRGB(a)})`; b.append(dot, document.createTextNode(a));
    $('hLegend').append(b);
  }
  for (const b of document.querySelectorAll('#hSeg span')) b.classList.toggle('on', b.dataset.v === view);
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
export function onTheme() { if (ctx) { paintWall(); renderGrid(); renderThreads(); } }

export async function initHome(c) {
  ctx = c;
  for (const b of document.querySelectorAll('#hSeg span')) b.onclick = () => { view = b.dataset.v; renderGrid(); };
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
  for (const b of document.querySelectorAll('[data-look]')) b.onclick = async () => {
    await ctx.saveSettings({ appearance: b.dataset.look }); paintWall(); renderGrid(); syncSettingsUI(); ctx.onAppearance?.();
  };
  if ((ctx.settings().wallpaper || 'bloom') === 'image') await loadWallImage();
  paintWall(); syncSettingsUI(); refresh(); renderGap(); renderHard();
}
