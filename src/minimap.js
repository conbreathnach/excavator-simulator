// Minimap: top-down terrain view with an optional cut/fill overlay (like machine-control guidance).
import { MAT, MATS } from './terrain-data.js';
import { clamp } from './util.js';

export class Minimap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.S = canvas.width;
    this.img = this.ctx.createImageData(this.S, this.S);
    this.mode = 0;          // 0 terrain, 1 cut/fill
    this.zoom = 0;          // 0 whole map, 1 close (96 m), 2 very close (48 m)
    this.t = 1;
    this.version = -1;
    this.cx = 0; this.cz = 0;
    this.base = null;
    this.job = null;
    this.hfSeen = null;
    this.dirty = null;
  }
  toggleMode() { this.mode = (this.mode + 1) % 2; this.version = -1; this.job = null; this.t = 1; }
  cycleZoom() { this.zoom = (this.zoom + 1) % 3; this.version = -1; this.job = null; this.t = 1; }
  _span() { return [256, 96, 48][this.zoom]; }

  /** Terrain edits only repaint the pixels they touched (world-space dirty box); a moved / re-zoomed view repaints everything. */
  _listen(hf) {
    this.hfSeen = hf; this.dirty = null;
    if (this.bctx) this.bctx.clearRect(0, 0, this.S, this.S);         // never show the previous site's map
    hf.onChange((i0, j0, i1, j1) => {
      if (hf !== this.hfSeen) return;
      const x0 = hf.minX + i0 * hf.cell, x1 = hf.minX + i1 * hf.cell, z0 = hf.minZ + j0 * hf.cell, z1 = hf.minZ + j1 * hf.cell;
      const d = this.dirty;
      if (!d) this.dirty = { x0, z0, x1, z1 };
      else { if (x0 < d.x0) d.x0 = x0; if (z0 < d.z0) d.z0 = z0; if (x1 > d.x1) d.x1 = x1; if (z1 > d.z1) d.z1 = z1; }
    });
  }

  /** Render if due. data: { hf, pal(Float32 linear rgb per mat), machine {x,z,yaw,swing}, truck {x,z}|null, bay, zone } */
  update(dt, data) {
    this.t += dt;
    const hf = data.hf;
    if (this.hfSeen !== hf) { this._listen(hf); this.version = -1; this.job = null; this.t = 1; }
    const moved = this.zoom > 0 && (Math.abs(data.machine.x - this.cx) > 1 || Math.abs(data.machine.z - this.cz) > 1);
    if (!this.job && this.t > 0.3) {
      if (this.version === -1 || moved) {
        const instant = this.version === -1;          // new site / mode / zoom: paint at once; only the scrolling view is spread over frames
        this.t = 0; this.version = 0; this.dirty = null;
        this.cx = this.zoom ? data.machine.x : 0; this.cz = this.zoom ? data.machine.z : 0;
        this.job = { hf, r0: 0, r1: this.S, c0: 0, c1: this.S, row: 0, cx: this.cx, cz: this.cz, span: this._span(), cut: this.mode === 1, full: true };
        if (instant) this._renderRows(data, this.S);
      } else if (this.dirty) {
        // partial repaint of just the changed rectangle (padded for the hillshade)
        const d = this.dirty, S = this.S, span = this._span(), step = span / S, x0 = this.cx - span / 2, z0 = this.cz - span / 2;
        this.dirty = null; this.t = 0;
        const c0 = Math.max(0, Math.floor((d.x0 - x0) / step) - 3), c1 = Math.min(S, Math.ceil((d.x1 - x0) / step) + 3);
        const r0 = Math.max(0, Math.floor((d.z0 - z0) / step) - 3), r1 = Math.min(S, Math.ceil((d.z1 - z0) / step) + 3);
        if (c1 > c0 && r1 > r0) this.job = { hf, r0, r1, c0, c1, row: r0, cx: this.cx, cz: this.cz, span, cut: this.mode === 1, full: false };
      }
    }
    if (this.job) this._renderRows(data, 16);
    this._draw(data);
  }

  _renderRows(data, rows) {
    const job = this.job, { hf } = job;
    if (hf !== data.hf) { this.job = null; this.version = -1; return; }       // world was replaced
    const { pal } = data;
    const S = this.S, span = job.span, d = this.img.data;
    const step = span / S;
    const x0 = job.cx - span / 2, z0 = job.cz - span / 2;
    const cut = job.cut;
    const N1 = hf.W, hArr = hf.h, h0Arr = hf.h0;
    const sh = Math.max(1, Math.round(1.5 / hf.cell));            // hillshade baseline in cells
    const lx = -0.5, lz = -0.6, ly = 0.65;
    const wl = hf.waterLevel;
    const j1 = Math.min(job.r1, job.row + rows);
    for (let j = job.row; j < j1; j++) {
      const z = z0 + j * step;
      for (let i = job.c0; i < job.c1; i++) {
        const x = x0 + i * step;
        const o = (j * S + i) * 4;
        if (x < hf.minX || z < hf.minZ || x > -hf.minX || z > -hf.minZ) { d[o] = 14; d[o + 1] = 16; d[o + 2] = 18; d[o + 3] = 255; continue; }
        const idx = hf.nearestIdx(x, z);
        const h = hArr[idx];
        const m = hf.surfaceMatIdx(idx);
        let r = pal[m * 3], g = pal[m * 3 + 1], b = pal[m * 3 + 2];
        // hillshade straight from the neighbouring vertices
        const ci = idx % N1, cj = (idx / N1) | 0;
        const iA = idx - Math.min(sh, ci), iB = idx + Math.min(sh, hf.N - ci), jA = idx - Math.min(sh, cj) * N1, jB = idx + Math.min(sh, hf.N - cj) * N1;
        const hx = ((hArr[iB] - hArr[iA]) / Math.max(1, (iB - iA))) * sh, hz = ((hArr[jB] - hArr[jA]) / Math.max(1, (jB - jA) / N1)) * sh;
        const nl = Math.hypot(hx, 1.5, hz);
        const shd = clamp(((-hx * lx * 0.5) + (1.5 * ly) + (-hz * lz * 0.5)) / nl * 1.1, 0.35, 1.2);
        if (cut) { const gr = (r * 0.3 + g * 0.59 + b * 0.11) * 0.5 + 0.18; r = g = b = gr; }
        r *= shd; g *= shd; b *= shd;
        // water
        if (wl > -1000 && h < wl) { const dep = clamp((wl - h) / 4, 0, 1); r = 0.05 + 0.02 * (1 - dep); g = 0.18 + 0.1 * (1 - dep); b = 0.35 + 0.2 * (1 - dep); }
        if (cut) {
          const dh = h - h0Arr[idx];
          if (dh < -0.12) { const k = clamp(-dh / 2.5, 0.25, 1); r = r * (1 - k) + 0.1 * k; g = g * (1 - k) + 0.45 * k; b = b * (1 - k) + 1.0 * k; }
          else if (dh > 0.12) { const k = clamp(dh / 2.5, 0.25, 1); r = r * (1 - k) + 1.0 * k; g = g * (1 - k) + 0.5 * k; b = b * (1 - k) + 0.1 * k; }
        }
        // linear -> sRGB approx
        d[o] = Math.min(255, Math.pow(Math.min(1, r), 0.4545) * 255);
        d[o + 1] = Math.min(255, Math.pow(Math.min(1, g), 0.4545) * 255);
        d[o + 2] = Math.min(255, Math.pow(Math.min(1, b), 0.4545) * 255);
        d[o + 3] = 255;
      }
    }
    job.row = j1;
    if (j1 >= job.r1) {
      if (!this.base) { this.base = document.createElement('canvas'); this.base.width = this.base.height = S; this.bctx = this.base.getContext('2d'); }
      if (job.full) this.bctx.putImageData(this.img, 0, 0);
      else this.bctx.putImageData(this.img, 0, 0, job.c0, job.r0, job.c1 - job.c0, job.r1 - job.r0);
      this.job = null;
    }
  }

  _draw(data) {
    const c = this.ctx, S = this.S;
    c.clearRect(0, 0, S, S);
    if (this.base) c.drawImage(this.base, 0, 0);
    const span = this._span();
    const toPx = (x, z) => [((x - (this.cx - span / 2)) / span) * S, ((z - (this.cz - span / 2)) / span) * S];
    // dig zone
    if (data.zone) {
      const z = data.zone;
      const [ax, az] = toPx(z.x0, z.z0), [bx, bz] = toPx(z.x1, z.z1);
      c.strokeStyle = 'rgba(255,140,30,0.95)'; c.setLineDash([4, 3]); c.lineWidth = 1.5;
      c.strokeRect(ax, az, bx - ax, bz - az); c.setLineDash([]);
    }
    if (data.bay) {
      const [bx, bz] = toPx(data.bay.x, data.bay.z);
      c.fillStyle = 'rgba(255,215,0,0.95)'; c.fillRect(bx - 3, bz - 3, 6, 6);
      c.strokeStyle = '#000'; c.lineWidth = 1; c.strokeRect(bx - 3, bz - 3, 6, 6);
    }
    if (data.truck) {
      const [tx, tz] = toPx(data.truck.x, data.truck.z);
      c.fillStyle = '#fff'; c.fillRect(tx - 3, tz - 5, 6, 10);
      c.strokeStyle = '#000'; c.strokeRect(tx - 3, tz - 5, 6, 10);
    }
    if (data.benchmark) { /* reserved */ }
    // machine arrow (undercarriage) + swing wedge
    const m = data.machine;
    const [mx, mz] = toPx(m.x, m.z);
    c.save();
    c.translate(mx, mz);
    c.rotate(-(m.yaw + m.swing));
    c.fillStyle = 'rgba(255,255,255,0.25)';
    c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 22, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); c.closePath(); c.fill();
    c.restore();
    c.save();
    c.translate(mx, mz); c.rotate(-m.yaw);
    c.fillStyle = '#f2b705'; c.strokeStyle = '#000'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(0, -8); c.lineTo(6, 7); c.lineTo(0, 4); c.lineTo(-6, 7); c.closePath(); c.fill(); c.stroke();
    c.restore();
    // north marker + border
    c.fillStyle = 'rgba(255,255,255,0.9)'; c.font = 'bold 10px sans-serif'; c.fillText('N', S / 2 - 3, 11);
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 2; c.strokeRect(1, 1, S - 2, S - 2);
  }
}
