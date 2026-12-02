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
  }
  toggleMode() { this.mode = (this.mode + 1) % 2; this.version = -1; }
  cycleZoom() { this.zoom = (this.zoom + 1) % 3; this.version = -1; }
  _span() { return [256, 96, 48][this.zoom]; }

  /** Render if due. data: { hf, pal(Float32 linear rgb per mat), machine {x,z,yaw,swing}, truck {x,z}|null, bay, zone } */
  update(dt, data) {
    this.t += dt;
    const hf = data.hf;
    const moved = this.zoom > 0 && (Math.abs(data.machine.x - this.cx) > 1 || Math.abs(data.machine.z - this.cz) > 1);
    if (this.t > 0.5 && (hf.version !== this.version || moved)) {
      this.t = 0; this.version = hf.version;
      this.cx = this.zoom ? data.machine.x : 0; this.cz = this.zoom ? data.machine.z : 0;
      this._renderBase(data);
    }
    this._draw(data);
  }

  _renderBase(data) {
    const { hf, pal } = data;
    const S = this.S, span = this._span();
    const d = this.img.data;
    const step = span / S;
    const x0 = this.cx - span / 2, z0 = this.cz - span / 2;
    const cut = this.mode === 1;
    // sun for hillshade
    const lx = -0.5, lz = -0.6, ly = 0.65;
    for (let j = 0; j < S; j++) {
      const z = z0 + j * step;
      for (let i = 0; i < S; i++) {
        const x = x0 + i * step;
        const o = (j * S + i) * 4;
        if (x < hf.minX || z < hf.minZ || x > -hf.minX || z > -hf.minZ) { d[o] = 14; d[o + 1] = 16; d[o + 2] = 18; d[o + 3] = 255; continue; }
        const idx = hf.nearestIdx(x, z);
        const h = hf.h[idx];
        let m = hf.surfaceMatIdx(idx);
        let r = pal[m * 3], g = pal[m * 3 + 1], b = pal[m * 3 + 2];
        // hillshade from neighbours
        const hx = hf.heightAt(x + 1.5, z) - hf.heightAt(x - 1.5, z), hz = hf.heightAt(x, z + 1.5) - hf.heightAt(x, z - 1.5);
        const nl = Math.hypot(hx, 3, hz);
        const sh = clamp(((-hx * lx * 0.5) + (3 * ly) + (-hz * lz * 0.5)) / nl * 1.1, 0.35, 1.2);
        if (cut) { const gr = (r * 0.3 + g * 0.59 + b * 0.11) * 0.5 + 0.18; r = g = b = gr; }
        r *= sh; g *= sh; b *= sh;
        // water
        if (hf.waterLevel > -1000 && h < hf.waterLevel) { const dep = clamp((hf.waterLevel - h) / 4, 0, 1); r = 0.05 + 0.02 * (1 - dep); g = 0.18 + 0.1 * (1 - dep); b = 0.35 + 0.2 * (1 - dep); }
        if (cut) {
          const dh = h - hf.h0[idx];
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
    if (!this.base) { this.base = document.createElement('canvas'); this.base.width = this.base.height = S; this.bctx = this.base.getContext('2d'); }
    this.bctx.putImageData(this.img, 0, 0);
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
