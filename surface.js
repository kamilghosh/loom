// A reusable ink surface: the full writing page and the Pencil card on Today both use it.
// Pencil always wins over palms and fingers, strokes are smooth variable-width outlines,
// and there are colors, an eraser and undo for drawings and diagrams.
import { BASE_WIDTH, drawStroke, setupInk } from './ink.js';

export class InkSurface {
  constructor(canvas, opts = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d', { desynchronized: true });
    this.cache = document.createElement('canvas');
    this.cctx = this.cache.getContext('2d');
    this.o = opts; // { inkColor(), fingerDraw(), onChange(), onPinchIn(), scrollable, onGrow(y), onStart() }
    this.strokes = []; this.past = [];
    this.tool = 'pen'; this.color = 0;
    this.live = null; this.erasing = null;
    this.lasso = null; this.sel = null; this.moving = null; // organize: lasso, then drag what you caught
    this.penSeen = false; this.lastPenAt = 0;
    this.touches = new Map(); this.pinchStart = 0;
    this.w = 0; this.h = 0; this.rect = null;
    this.bind();
    // Keep the drawing buffer exactly the size of the canvas on screen (growing card, rotation, split view).
    // A buffer that lags its box gets stretched, and the ink drifts away from the nib.
    if (window.ResizeObserver) new ResizeObserver(() => {
      const r = this.cv.getBoundingClientRect();
      if (Math.abs(r.width - this.w) > .5 || Math.abs(r.height - this.h) > .5) this.resize();
    }).observe(canvas);
  }

  get hasInk() { return this.strokes.length > 0; }

  resize() {
    const r = this.cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    if (!r.width || !r.height) return;
    this.w = r.width; this.h = r.height;
    for (const c of [this.cv, this.cache]) { c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); }
    this.ctx.setTransform(d, 0, 0, d, 0, 0); this.cctx.setTransform(d, 0, 0, d, 0, 0);
    this.redraw();
  }

  redraw() {
    this.cctx.clearRect(0, 0, this.w, this.h);
    setupInk(this.cctx, this.o.inkColor());
    for (const s of this.strokes) drawStroke(this.cctx, s);
    this.present();
  }

  present(pred) {
    const d = window.devicePixelRatio || 1;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    this.ctx.drawImage(this.cache, 0, 0);
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
    if (this.live) { setupInk(this.ctx, this.o.inkColor()); drawStroke(this.ctx, this.live.s, pred); }
    const c = this.ctx;
    if (this.lasso && this.lasso.length > 1) {
      c.save(); c.strokeStyle = '#0A84FF'; c.lineWidth = 1.5; c.setLineDash([5, 5]); c.fillStyle = 'rgba(10,132,255,.06)';
      c.beginPath(); this.lasso.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.fill(); c.stroke(); c.restore();
    }
    if (this.sel?.box) {
      const b = this.sel.box;
      c.save(); c.strokeStyle = '#0A84FF'; c.lineWidth = 1.5; c.setLineDash([6, 4]); c.fillStyle = 'rgba(10,132,255,.05)';
      c.beginPath(); c.roundRect(b.x0 - 8, b.y0 - 8, b.x1 - b.x0 + 16, b.y1 - b.y0 + 16, 10); c.fill(); c.stroke(); c.restore();
    }
  }

  clearSelection() { if (this.sel || this.lasso) { this.sel = null; this.lasso = null; this.present(); this.o.onSelect?.(null); } }

  finishLasso() {
    const poly = this.lasso; this.lasso = null;
    if (!poly || poly.length < 3) { this.sel = null; this.present(); return; }
    const inside = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    const idx = [];
    this.strokes.forEach((s, i) => { const hit = s.pts.filter(p => inside(p[0], p[1])).length; if (hit >= Math.max(1, s.pts.length * .5)) idx.push(i); });
    const texts = this.o.pickTexts?.(inside) || [];
    if (!idx.length && !texts.length) { this.sel = null; this.present(); return; }
    this.sel = { idx, texts }; this.sel.box = this.selBox(); this.present(); this.o.onSelect?.(this.sel);
  }

  selBox() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of this.sel.idx) for (const [x, y] of this.strokes[i].pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    for (const r of this.sel.texts.map(id => this.o.textRect?.(id)).filter(Boolean)) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
    return { x0, y0, x1, y1 };
  }

  moveSelection(dx, dy) {
    if (!this.moving.snapped) {
      this.snapshot(); this.moving.snapped = true;
      // copy the moved strokes so undo keeps the originals
      for (const i of this.sel.idx) this.strokes[i] = { ...this.strokes[i], pts: this.strokes[i].pts.map(p => p.slice()) };
    }
    for (const i of this.sel.idx) for (const p of this.strokes[i].pts) { p[0] += dx; p[1] += dy; }
    if (this.sel.texts.length) this.o.moveTexts?.(this.sel.texts, dx, dy);
    const b = this.sel.box; b.x0 += dx; b.x1 += dx; b.y0 += dy; b.y1 += dy;
    this.redraw();
  }

  snapshot() { this.past.push(this.strokes.slice()); if (this.past.length > 60) this.past.shift(); }
  undo() { if (!this.past.length) return false; this.strokes = this.past.pop(); this.redraw(); this.changed(); return true; }
  clear() { if (!this.strokes.length) return false; this.snapshot(); this.strokes = []; this.redraw(); this.changed(); return true; }
  load(strokes) { this.strokes = strokes.slice(); this.past = []; this.redraw(); this.changed(); }
  take() { const s = this.strokes; this.strokes = []; this.past = []; this.redraw(); this.changed(); return s; }
  changed() { this.o.onChange?.(); }

  // Measured on every sample: the page can scroll or the card can grow mid-stroke.
  pt(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  pressure(e) { return e.pointerType === 'pen' ? (e.pressure > 0 ? e.pressure : 0.35) : 0.4; }
  canDraw(e) {
    if (e.pointerType === 'pen' || e.pointerType === 'mouse') return true;
    return e.pointerType === 'touch' && this.o.fingerDraw?.() && !this.penSeen;
  }

  addPoint(e) {
    const [x, y] = this.pt(e), pts = this.live.s.pts, last = pts[pts.length - 1];
    if (last && Math.hypot(x - last[0], y - last[1]) < 0.35) { last[2] = Math.max(last[2], this.pressure(e)); return; }
    pts.push([x, y, this.pressure(e)]);
    if (this.o.onGrow && y > this.h - 70) this.o.onGrow(y);
  }

  eraseAt(e) {
    const [x, y] = this.pt(e), r = 12;
    const keep = this.strokes.filter(s => !s.pts.some(p => Math.hypot(p[0] - x, p[1] - y) < r + s.w));
    if (keep.length !== this.strokes.length) {
      if (!this.erasing.snapped) { this.snapshot(); this.erasing.snapped = true; }
      this.strokes = keep; this.redraw(); this.changed();
    }
  }

  bind() {
    const cv = this.cv;
    cv.addEventListener('pointerdown', e => {
      if (e.pointerType === 'pen') {
        this.penSeen = true; this.lastPenAt = performance.now();
        if (this.live && this.live.type !== 'pen') { this.live = null; this.present(); } // the Pencil wins over a palm
        this.touches.clear(); this.pinchStart = 0;
      }
      if (this.canDraw(e) && !this.live && !this.erasing && !this.lasso && !this.moving) {
        this.rect = cv.getBoundingClientRect();
        try { cv.setPointerCapture(e.pointerId); } catch {}
        const [px, py] = this.pt(e);
        if (this.tool === 'text') { this.o.onTextTap?.(px, py); return; }
        if (this.tool === 'lasso') {
          const b = this.sel?.box;
          if (b && px > b.x0 - 12 && px < b.x1 + 12 && py > b.y0 - 12 && py < b.y1 + 12) { this.moving = { id: e.pointerId, last: [px, py], snapped: false }; return; }
          this.sel = null; this.o.onSelect?.(null); this.lasso = [[px, py]]; this.lassoId = e.pointerId; this.present(); return;
        }
        if (this.sel) this.clearSelection();
        this.o.onStart?.();
        if (this.tool === 'eraser') { this.erasing = { id: e.pointerId, snapped: false }; this.eraseAt(e); return; }
        this.live = { id: e.pointerId, type: e.pointerType, s: { w: BASE_WIDTH, pts: [] } };
        if (this.color) this.live.s.c = this.color;
        this.addPoint(e); this.present();
        return;
      }
      if (e.pointerType === 'touch') {
        this.touches.set(e.pointerId, [e.clientX, e.clientY]);
        if (this.touches.size === 2) this.pinchStart = this.spread();
      }
    });
    cv.addEventListener('pointermove', e => {
      if (this.erasing && e.pointerId === this.erasing.id) { this.eraseAt(e); return; }
      if (this.lasso && e.pointerId === this.lassoId) { this.lasso.push(this.pt(e)); this.present(); return; }
      if (this.moving && e.pointerId === this.moving.id) {
        const [x, y] = this.pt(e), [lx, ly] = this.moving.last; this.moving.last = [x, y];
        this.moveSelection(x - lx, y - ly); return;
      }
      if (this.live && e.pointerId === this.live.id) {
        const evs = e.getCoalescedEvents?.() || [];
        (evs.length ? evs : [e]).forEach(ev => this.addPoint(ev));
        const pred = (e.getPredictedEvents?.() || []).slice(0, 3).map(p => [...this.pt(p), this.pressure(p)]);
        this.present(pred);
        if (this.live.type === 'pen') this.lastPenAt = performance.now();
        return;
      }
      if (this.touches.has(e.pointerId)) {
        this.touches.set(e.pointerId, [e.clientX, e.clientY]);
        const quiet = performance.now() - this.lastPenAt > 600;
        if (this.o.onPinchIn && quiet && !this.live && this.touches.size === 2 && this.pinchStart && this.spread() < this.pinchStart * 0.62) {
          this.touches.clear(); this.pinchStart = 0; this.o.onPinchIn();
        }
      }
    });
    const end = e => {
      if (this.erasing && e.pointerId === this.erasing.id) { this.erasing = null; return; }
      if (this.lasso && e.pointerId === this.lassoId) { this.finishLasso(); return; }
      if (this.moving && e.pointerId === this.moving.id) { this.moving = null; this.changed(); return; }
      if (this.live && e.pointerId === this.live.id) {
        if (e.type === 'pointerup') this.addPoint(e);
        if (this.live.s.pts.length) { this.snapshot(); this.strokes.push(this.live.s); setupInk(this.cctx, this.o.inkColor()); drawStroke(this.cctx, this.live.s); }
        this.live = null; this.present(); this.changed();
      }
      this.touches.delete(e.pointerId);
      if (this.touches.size < 2) this.pinchStart = 0;
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('lostpointercapture', end);
    // iPadOS would otherwise take Pencil drags for selection or Scribble and cancel the stroke.
    // On a scrolling page only the Pencil (and a drawing finger) is captured, so fingers still scroll.
    const own = ev => {
      if (!this.o.scrollable) { ev.preventDefault(); return; }
      const drawingFinger = this.o.fingerDraw?.() && !this.penSeen;
      if (drawingFinger || [...ev.touches, ...ev.changedTouches].some(t => t.touchType === 'stylus')) ev.preventDefault();
    };
    for (const t of ['touchstart', 'touchmove', 'touchend']) cv.addEventListener(t, own, { passive: false });
  }

  spread() { const [a, b] = [...this.touches.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); }
}
