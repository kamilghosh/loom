// Ink. Strokes are stored as vectors: { w, pts: [[x, y, pressure], ...] }.
// Each stroke is rendered as one filled, variable-width outline (no joints, no beading),
// so live writing, the saved page and the thumbnails in the web all look identical.

export const BASE_WIDTH = 2.7;
// Pen colors for drawings and diagrams. 0 is the page's own ink (follows light/dark).
export const PEN_COLORS = [null, '#0A84FF', '#FF453A', '#30D158', '#FF9F0A', '#FFD60A', '#7EDC6F'];
// Colors 5 and 6 are highlighters: wide, flat, translucent, laid under the meaning of the page.
export const isHighlighter = c => c >= 5;

// Apple Pencil reports light handwriting at low pressure; a sqrt curve keeps
// normal writing full-bodied while still letting a hard press go bold.
const radius = (w, p) => (w * (0.42 + 0.95 * Math.sqrt(Math.max(0, Math.min(1, p))))) / 2;

// Build the left/right edges of the stroke.
function edges(pts, w) {
  const n = pts.length;
  const L = [], R = [], rs = [];
  // Light pressure smoothing (both directions) so width never jumps.
  const ps = pts.map(p => p[2]);
  for (let i = 1; i < n; i++) ps[i] = ps[i - 1] * 0.55 + ps[i] * 0.45;
  for (let i = n - 2; i >= 0; i--) ps[i] = ps[i] * 0.6 + ps[i + 1] * 0.4;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    // A soft entry, like a nib touching down.
    const entry = Math.min(1, 0.55 + i * 0.15);
    const r = radius(w, ps[i]) * entry;
    rs.push(r);
    L.push([pts[i][0] - dy * r, pts[i][1] + dx * r]);
    R.push([pts[i][0] + dy * r, pts[i][1] - dx * r]);
  }
  return { L, R, rs };
}

function smoothLine(ctx, P, first) {
  if (first) ctx.moveTo(P[0][0], P[0][1]); else ctx.lineTo(P[0][0], P[0][1]);
  for (let i = 1; i < P.length - 1; i++) {
    const mx = (P[i][0] + P[i + 1][0]) / 2, my = (P[i][1] + P[i + 1][1]) / 2;
    ctx.quadraticCurveTo(P[i][0], P[i][1], mx, my);
  }
  const last = P[P.length - 1];
  ctx.lineTo(last[0], last[1]);
}

// Fill gaps between far-apart samples so corners and fast strokes stay exact.
function densify(src, step = 2) {
  const out = [src[0]];
  for (let i = 1; i < src.length; i++) {
    const a = src[i - 1], b = src[i];
    const k = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
    for (let j = 1; j < k; j++) {
      const t = j / k;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
    out.push(b);
  }
  return out;
}

export function drawStroke(ctx, s, extra) {
  if (isHighlighter(s.c)) {
    const pts = extra && extra.length ? s.pts.concat(extra) : s.pts;
    ctx.save();
    ctx.globalAlpha = .38; ctx.strokeStyle = PEN_COLORS[s.c]; ctx.lineWidth = 16; ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'multiply';
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    if (pts.length === 1) ctx.lineTo(pts[0][0] + 1, pts[0][1]);
    ctx.stroke(); ctx.restore(); return;
  }
  if (s.c && PEN_COLORS[s.c]) {
    ctx.save(); ctx.fillStyle = PEN_COLORS[s.c];
    drawStrokeShape(ctx, s, extra);
    ctx.restore(); return;
  }
  drawStrokeShape(ctx, s, extra);
}

function drawStrokeShape(ctx, s, extra) {
  const pts = densify(extra && extra.length ? s.pts.concat(extra) : s.pts);
  const n = pts.length;
  if (!n) return;
  if (n === 1) {
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], radius(s.w, pts[0][2]) * 1.25, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const { L, R, rs } = edges(pts, s.w);
  ctx.beginPath();
  smoothLine(ctx, L, true);
  // Round end cap
  const e = pts[n - 1], ea = Math.atan2(L[n - 1][1] - e[1], L[n - 1][0] - e[0]);
  ctx.arc(e[0], e[1], rs[n - 1], ea, ea + Math.PI, true);
  smoothLine(ctx, R.slice().reverse(), false);
  // Round start cap
  const st = pts[0], sa = Math.atan2(R[0][1] - st[1], R[0][0] - st[0]);
  ctx.arc(st[0], st[1], rs[0], sa, sa + Math.PI, true);
  ctx.closePath();
  ctx.fill('nonzero');
  // Sharp turns (the point of a "v", a dotted i) can pinch the outline: fill them in.
  for (let i = 1; i < n - 1; i++) {
    const ax = pts[i][0] - pts[i - 1][0], ay = pts[i][1] - pts[i - 1][1];
    const bx = pts[i + 1][0] - pts[i][0], by = pts[i + 1][1] - pts[i][1];
    if (ax * bx + ay * by < 0) {
      ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1], rs[i] * 0.82, 0, Math.PI * 2); ctx.fill();
    }
  }
}

export function setupInk(ctx, color) {
  ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
}

export function bounds(strokes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const [x, y] of s.pts) {
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

// Move strokes so their bounding box starts at (pad, pad). Returns { strokes, w, h }.
// Text boxes typed or dictated onto the canvas: { x, y, w, h, text } in page coordinates.
export const TEXT_FONT = '400 20px "New York", "Iowan Old Style", Georgia, serif';
export const TEXT_LH = 28;

export function normalize(strokes, pad = 12, texts = []) {
  const b = bounds(strokes.length ? strokes : [{ pts: [[texts[0]?.x || 0, texts[0]?.y || 0]] }]);
  for (const t of texts) { b.x0 = Math.min(b.x0, t.x); b.y0 = Math.min(b.y0, t.y); b.x1 = Math.max(b.x1, t.x + t.w); b.y1 = Math.max(b.y1, t.y + t.h); }
  b.w = b.x1 - b.x0; b.h = b.y1 - b.y0;
  const out = strokes.map(s => ({ w: s.w, ...(s.c ? { c: s.c } : {}), pts: s.pts.map(([x, y, p]) => [
    Math.round((x - b.x0 + pad) * 10) / 10, Math.round((y - b.y0 + pad) * 10) / 10, Math.round(p * 100) / 100,
  ]) }));
  const tx = texts.map(t => ({ x: Math.round(t.x - b.x0 + pad), y: Math.round(t.y - b.y0 + pad), w: Math.round(t.w), h: Math.round(t.h), text: t.text }));
  return { strokes: out, texts: tx, w: b.w + pad * 2, h: b.h + pad * 2 };
}

function wrapText(ctx, text, width) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > width && line) { lines.push(line); line = w; } else line = t; }
    lines.push(line);
  }
  return lines;
}

// Render a note's strokes into a canvas no larger than maxW x maxH (device pixels).
export function renderNote(note, { maxW = 600, maxH = 400, color = '#1d1d1b', bg = null, canvas } = {}) {
  const scale = Math.min(maxW / note.w, maxH / note.h, 2);
  const c = canvas || document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(note.w * scale));
  c.height = Math.max(1, Math.ceil(note.h * scale));
  const ctx = c.getContext('2d');
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  setupInk(ctx, color);
  note.strokes.forEach(s => drawStroke(ctx, s));
  if (note.texts?.length) {
    ctx.font = TEXT_FONT; ctx.fillStyle = color; ctx.textBaseline = 'top';
    for (const t of note.texts) wrapText(ctx, t.text, t.w).forEach((l, i) => ctx.fillText(l, t.x, t.y + 4 + i * TEXT_LH));
  }
  return c;
}
