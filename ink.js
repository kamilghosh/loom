// Pressure-sensitive ink. Strokes are stored as vectors: { w, pts: [[x, y, p], ...] }.

export const BASE_WIDTH = 2.6;

const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const widthAt = (w, p) => w * (0.35 + p * 1.15);

// Draw segment i of a stroke (i >= 1). Calling this for i = 1..n-1 renders the whole stroke,
// so live writing and redraws produce identical ink.
export function drawSegment(ctx, pts, i, w) {
  const a = pts[i - 1], b = pts[i];
  const start = i === 1 ? pts[0] : mid(pts[i - 2], a);
  const end = mid(a, b);
  ctx.lineWidth = widthAt(w, a[2]);
  ctx.beginPath();
  ctx.moveTo(start[0], start[1]);
  ctx.quadraticCurveTo(a[0], a[1], end[0], end[1]);
  ctx.stroke();
}

export function drawTail(ctx, pts, w) {
  const n = pts.length;
  if (n < 2) return;
  const a = mid(pts[n - 2], pts[n - 1]), b = pts[n - 1];
  ctx.lineWidth = widthAt(w, b[2]);
  ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
}

export function drawDot(ctx, pt, w) {
  ctx.beginPath();
  ctx.arc(pt[0], pt[1], widthAt(w, pt[2]) / 2, 0, Math.PI * 2);
  ctx.fill();
}

export function drawStroke(ctx, s) {
  if (s.pts.length === 1) return drawDot(ctx, s.pts[0], s.w);
  for (let i = 1; i < s.pts.length; i++) drawSegment(ctx, s.pts, i, s.w);
  drawTail(ctx, s.pts, s.w);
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
export function normalize(strokes, pad = 12) {
  const b = bounds(strokes);
  const out = strokes.map(s => ({ w: s.w, pts: s.pts.map(([x, y, p]) => [
    Math.round((x - b.x0 + pad) * 10) / 10, Math.round((y - b.y0 + pad) * 10) / 10, Math.round(p * 100) / 100,
  ]) }));
  return { strokes: out, w: b.w + pad * 2, h: b.h + pad * 2 };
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
  return c;
}
