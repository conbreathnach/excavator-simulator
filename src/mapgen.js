// Map generation helpers: terrain passes, roads, ponds, strata painting, pavement and keep-out-aware scattering.
import { Noise, Rand, clamp, lerp, smoothstep, hash01 } from './util.js';
import { MAT, MATS } from './terrain-data.js';

export class MapCtx {
  constructor(world, seed) {
    this.world = world;
    this.hf = world.hf;
    this.rng = new Rand(seed);
    this.seed = seed;
    this.noise = new Noise(seed ^ 0x5bd1e995);
    this.noise2 = new Noise((seed * 31 + 7) | 0);
    this.noise3 = new Noise((seed * 131 + 11) | 0);
    const n = this.hf.W * this.hf.W;
    this.pav = new Float32Array(n);
    this.pavM = new Uint8Array(n);
    this.pad = { x: 0, z: 0, r0: 36, r1: 62, y: 0 };
    this.roads = [];
    this.truck = { in: [], out: [], bay: null };
    this.spawn = { x: 0, z: 14, yaw: 0 };
    // occupancy grid (3 m cells) for scatter keep-outs
    this.og = 3;
    this.on = Math.ceil(this.hf.size / this.og);
    this.occ = new Uint8Array(this.on * this.on);
    this.size = this.hf.size;
    this.half = this.hf.size / 2;
  }
  get hfH() { return this.hf.h; }

  // -------------------------------------------------------------- terrain
  /** Fill heights using fn(x,z,ctx) */
  heights(fn) {
    const hf = this.hf, W = hf.W;
    for (let j = 0; j <= hf.N; j++) {
      const z = hf.minZ + j * hf.cell;
      for (let i = 0; i <= hf.N; i++) {
        const x = hf.minX + i * hf.cell;
        hf.h[j * W + i] = fn(x, z);
      }
    }
  }
  /** Soft rim: raises terrain near the map border so the horizon is closed. */
  rim(start, end, height, rough = 0.5, noiseScale = 0.02) {
    const hf = this.hf, W = hf.W, half = this.half;
    for (let j = 0; j <= hf.N; j++) {
      const z = hf.minZ + j * hf.cell;
      for (let i = 0; i <= hf.N; i++) {
        const x = hf.minX + i * hf.cell;
        const d = Math.max(Math.abs(x), Math.abs(z));
        const t = smoothstep(half - start, half - end, d);
        if (t <= 0) continue;
        const n = 0.55 + 0.45 * this.noise3.fbm(x * noiseScale, z * noiseScale, 3);
        hf.h[j * W + i] += t * t * height * (1 - rough + rough * n * 1.5);
      }
    }
  }
  flattenCircle(cx, cz, r0, r1, level) {
    const hf = this.hf, W = hf.W;
    const i0 = Math.max(0, Math.floor((cx - r1 - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((cx + r1 - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((cz - r1 - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((cz + r1 - hf.minZ) * hf.invCell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = hf.minX + i * hf.cell, z = hf.minZ + j * hf.cell;
      const d = Math.hypot(x - cx, z - cz);
      const w = 1 - smoothstep(r0, r1, d);
      if (w > 0) hf.h[j * W + i] = lerp(hf.h[j * W + i], level, w);
    }
  }
  flattenRect(cx, cz, hw, hd, yaw, blend, level) {
    const hf = this.hf, W = hf.W;
    const R = Math.hypot(hw, hd) + blend;
    const i0 = Math.max(0, Math.floor((cx - R - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((cx + R - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((cz - R - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((cz + R - hf.minZ) * hf.invCell));
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = hf.minX + i * hf.cell - cx, z = hf.minZ + j * hf.cell - cz;
      const lx = Math.abs(x * c - z * s), lz = Math.abs(x * s + z * c);
      const dx = Math.max(0, lx - hw), dz = Math.max(0, lz - hd);
      const d = Math.hypot(dx, dz);
      const w = 1 - smoothstep(0, blend, d);
      if (w > 0) hf.h[j * W + i] = lerp(hf.h[j * W + i], level, w);
    }
  }
  basin(cx, cz, r, depth, power = 1.6) {
    const hf = this.hf, W = hf.W;
    const R = r * 1.1;
    const i0 = Math.max(0, Math.floor((cx - R - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((cx + R - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((cz - R - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((cz + R - hf.minZ) * hf.invCell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = hf.minX + i * hf.cell, z = hf.minZ + j * hf.cell;
      const nz = this.noise2.noise2(x * 0.08, z * 0.08) * 0.12;
      const d = Math.hypot(x - cx, z - cz) / r * (1 + nz);
      if (d >= 1) continue;
      const w = Math.pow(1 - d * d, power);
      hf.h[j * W + i] -= depth * w;
    }
  }
  /** Raise a mound (crater rim etc). */
  mound(cx, cz, r, height, power = 1.5) { this.basin(cx, cz, r, -height, power); }

  /** Carve a road along a polyline. opts: width, blend, surf, skin, pave:{t,mat}, level offset. */
  road(pts, o = {}) {
    const hf = this.hf, W = hf.W;
    const width = o.width ?? 6, blend = o.blend ?? 5;
    // node heights smoothed
    const hs = pts.map((p) => hf.heightAt(p[0], p[1]));
    for (let pass = 0; pass < 6; pass++) for (let i = 1; i < hs.length - 1; i++) hs[i] = (hs[i - 1] + hs[i] * 2 + hs[i + 1]) / 4;
    if (o.level != null) hs.fill(o.level);
    for (let s = 0; s < pts.length - 1; s++) {
      const ax = pts[s][0], az = pts[s][1], bx = pts[s + 1][0], bz = pts[s + 1][1];
      const ha = hs[s], hb = hs[s + 1];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      const R = width / 2 + blend;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((Math.max(ax, bx) + R - hf.minX) * hf.invCell));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - R - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((Math.max(az, bz) + R - hf.minZ) * hf.invCell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = hf.minX + i * hf.cell, z = hf.minZ + j * hf.cell;
        let t = L2 > 0 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0;
        t = clamp(t, 0, 1);
        const px = ax + dx * t, pz = az + dz * t;
        const d = Math.hypot(x - px, z - pz);
        if (d > R) continue;
        const idx = j * W + i;
        const w = 1 - smoothstep(width / 2, width / 2 + blend, d);
        const target = lerp(ha, hb, t) + (o.crown ?? 0) * (1 - d / (width / 2 + 0.01) > 0 ? 1 : 0);
        hf.h[idx] = lerp(hf.h[idx], target, w);
        if (d < width / 2 + (o.edge ?? 0.6)) {
          this._roadPaint(idx, o, d / (width / 2));
        }
      }
    }
    this.markRoad(pts, width + (o.keep ?? 6));
    this.roads.push({ pts, width });
  }
  _roadPaint(idx, o, f) {
    const hf = this.hf;
    if (o.surf != null) { hf.surf[idx] = o.surf; hf.skin[idx] = Math.round((o.skin ?? 0.5) / 0.02); hf.top[idx] = Math.max(hf.top[idx], hf.skin[idx] + 6); }
    if (o.pave && f < 1.0) { this.pav[idx] = o.pave.t; this.pavM[idx] = o.pave.mat; }
    if (o.sub != null) hf.sub[idx] = o.sub;
  }

  // ----------------------------------------------------------- occupancy
  _occIdx(x, z) { return clamp(Math.floor((z + this.half) / this.og), 0, this.on - 1) * this.on + clamp(Math.floor((x + this.half) / this.og), 0, this.on - 1); }
  markCircle(cx, cz, r) {
    const g = this.og;
    for (let z = cz - r; z <= cz + r + g; z += g) for (let x = cx - r; x <= cx + r + g; x += g) {
      if ((x - cx) ** 2 + (z - cz) ** 2 <= (r + g) ** 2) this.occ[this._occIdx(x, z)] = 1;
    }
  }
  markRect(cx, cz, hw, hd, yaw = 0, margin = 1) {
    const c = Math.cos(yaw), s = Math.sin(yaw), g = this.og;
    const R = Math.hypot(hw, hd) + margin;
    for (let z = cz - R; z <= cz + R + g; z += g) for (let x = cx - R; x <= cx + R + g; x += g) {
      const dx = x - cx, dz = z - cz;
      const lx = Math.abs(dx * c - dz * s), lz = Math.abs(dx * s + dz * c);
      if (lx <= hw + margin + g * 0.5 && lz <= hd + margin + g * 0.5) this.occ[this._occIdx(x, z)] = 1;
    }
  }
  markRoad(pts, width) {
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, az] = pts[s], [bx, bz] = pts[s + 1];
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / (this.og * 0.7)));
      for (let k = 0; k <= n; k++) this.markCircle(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, width / 2);
    }
  }
  isFree(x, z) { return this.occ[this._occIdx(x, z)] === 0 && Math.abs(x) < this.half - 6 && Math.abs(z) < this.half - 6; }

  // ---------------------------------------------------------------- strata
  /**
   * Paint strata everywhere. cfg: { surf, skin, top, subs:[[mat,weight]...], subScale, rock:[min,max], rockScale, outcrop }
   */
  strata(cfg) {
    const hf = this.hf, W = hf.W;
    const n1 = this.noise2, n2 = this.noise3;
    const subs = cfg.subs || [[MAT.CLAY, 1]];
    const tot = subs.reduce((a, s) => a + s[1], 0);
    for (let j = 0; j <= hf.N; j++) {
      const z = hf.minZ + j * hf.cell;
      for (let i = 0; i <= hf.N; i++) {
        const x = hf.minX + i * hf.cell, idx = j * W + i;
        const v = (n1.fbm(x * (cfg.subScale ?? 0.012), z * (cfg.subScale ?? 0.012), 2) * 0.5 + 0.5) * tot;
        let acc = 0, sub = subs[subs.length - 1][0];
        for (const [m, w] of subs) { acc += w; if (v <= acc) { sub = m; break; } }
        hf.sub[idx] = sub;
        if (!cfg.keepSurf) hf.surf[idx] = cfg.surf ?? MAT.GRASS;
        if (!cfg.keepSurf) hf.skin[idx] = Math.round((cfg.skin ?? 0.05) / 0.02);
        const topT = (cfg.top ?? 0.35) * (0.75 + 0.5 * (n2.noise2(x * 0.05, z * 0.05) * 0.5 + 0.5));
        hf.top[idx] = clamp(Math.round(Math.max(topT, (cfg.skin ?? 0.05) + 0.1) / 0.02), 0, 255);
        const rr = n2.fbm(x * (cfg.rockScale ?? 0.01), z * (cfg.rockScale ?? 0.01), 3) * 0.5 + 0.5;
        let depth = lerp(cfg.rock?.[0] ?? 3, cfg.rock?.[1] ?? 8, rr);
        if (cfg.outcrop) {
          const o = n1.fbm(x * 0.02 + 40, z * 0.02 - 17, 3);
          if (o > cfg.outcrop) depth = -2.5;
          else if (o > cfg.outcrop - 0.06) depth = lerp(depth, -1, (o - (cfg.outcrop - 0.06)) / 0.06);
        }
        hf.rk[idx] = hf.h[idx] - depth;
      }
    }
  }
  /** Paint a surface material inside a circle (soft edge). */
  paintCircle(cx, cz, r, mat, skin = 0.3, soft = 0.2) {
    const hf = this.hf, W = hf.W;
    const R = r * (1 + soft);
    const i0 = Math.max(0, Math.floor((cx - R - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((cx + R - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((cz - R - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((cz + R - hf.minZ) * hf.invCell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = hf.minX + i * hf.cell, z = hf.minZ + j * hf.cell;
      const d = Math.hypot(x - cx, z - cz) + this.noise2.noise2(x * 0.3, z * 0.3) * r * 0.08;
      if (d > r) continue;
      const idx = j * W + i;
      hf.surf[idx] = mat; hf.skin[idx] = Math.round(skin / 0.02);
      if (hf.top[idx] < hf.skin[idx] + 5) hf.top[idx] = hf.skin[idx] + 5;
    }
  }
  paintRect(cx, cz, hw, hd, yaw, mat, skin = 0.3) {
    const hf = this.hf, W = hf.W;
    const R = Math.hypot(hw, hd) + 1;
    const i0 = Math.max(0, Math.floor((cx - R - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((cx + R - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((cz - R - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((cz + R - hf.minZ) * hf.invCell));
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = hf.minX + i * hf.cell - cx, z = hf.minZ + j * hf.cell - cz;
      const lx = Math.abs(x * c - z * s), lz = Math.abs(x * s + z * c);
      if (lx > hw || lz > hd) continue;
      const idx = j * W + i;
      hf.surf[idx] = mat; hf.skin[idx] = Math.round(skin / 0.02);
      if (hf.top[idx] < hf.skin[idx] + 5) hf.top[idx] = hf.skin[idx] + 5;
    }
  }
  /** Pavement slab (hard layer) in a rect. */
  pave(cx, cz, hw, hd, yaw, mat, thick) {
    const hf = this.hf, W = hf.W;
    const R = Math.hypot(hw, hd) + 1;
    const i0 = Math.max(0, Math.floor((cx - R - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((cx + R - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((cz - R - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((cz + R - hf.minZ) * hf.invCell));
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = hf.minX + i * hf.cell - cx, z = hf.minZ + j * hf.cell - cz;
      const lx = Math.abs(x * c - z * s), lz = Math.abs(x * s + z * c);
      if (lx > hw || lz > hd) continue;
      this.pav[j * W + i] = thick; this.pavM[j * W + i] = mat;
    }
  }
  /** Instant heap of loose material (cone-ish) on the terrain. */
  heap(cx, cz, r, height, mat = MAT.FILL) {
    const hf = this.hf, W = hf.W;
    const i0 = Math.max(0, Math.floor((cx - r - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((cx + r - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((cz - r - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((cz + r - hf.minZ) * hf.invCell));
    const heaps = this._heaps || (this._heaps = []);
    heaps.push([i0, i1, j0, j1, cx, cz, r, height, mat]);
  }
  _applyHeaps() {
    const hf = this.hf, W = hf.W;
    for (const [i0, i1, j0, j1, cx, cz, r, height, mat] of this._heaps || []) {
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = hf.minX + i * hf.cell, z = hf.minZ + j * hf.cell;
        const d = Math.hypot(x - cx, z - cz) / r;
        if (d >= 1) continue;
        const idx = j * W + i;
        const hh = height * Math.pow(1 - d, 1.15) * (0.9 + 0.2 * this.noise2.noise2(x * 0.5, z * 0.5));
        hf.h[idx] += hh;
        hf.fill[idx] = mat;
        this._loose = this._loose || new Map();
        this._loose.set(idx, (this._loose.get(idx) || 0) + hh);
      }
    }
  }

  /** Finish: apply pavement/heaps, compute everything the heightfield needs. */
  finish() {
    const hf = this.hf;
    // pavement bottoms relative to the final base heights (before heaps are added)
    for (let i = 0; i < hf.h.length; i++) {
      if (this.pav[i] > 0) { hf.pb[i] = hf.h[i] - this.pav[i]; hf.pmat[i] = this.pavM[i]; }
    }
    this._applyHeaps();
    const loose = this._loose;
    // ground = surface without the loose heaps
    if (loose) for (const [idx, hh] of loose) hf.h[idx] -= hh;
    hf.finalize();
    if (loose) for (const [idx, hh] of loose) hf.h[idx] += hh;
    hf.markAllDirty();
  }

  // --------------------------------------------------------------- scatter
  /** Random points satisfying constraints. fn(x,z,h,slope) -> weight 0..1 (or false). */
  scatter(count, fn, tries = 40) {
    const out = [];
    const hf = this.hf, rng = this.rng, half = this.half - 8;
    for (let t = 0; t < count * tries && out.length < count; t++) {
      const x = rng.range(-half, half), z = rng.range(-half, half);
      if (!this.isFree(x, z)) continue;
      const h = hf.heightAt(x, z);
      const sl = hf.slopeAt(x, z);
      const w = fn(x, z, h, sl);
      if (!w || rng.next() > (w === true ? 1 : w)) continue;
      out.push([x, z, h]);
    }
    return out;
  }
}

/** Work pad: dig markers, spoil heaps, truck bay, materials, cabin. Returns nothing; fills ctx.spawn/truck. */
export function setupWorkPad(ctx, o = {}) {
  const { world, rng } = ctx;
  const hf = ctx.hf;
  const py = ctx.pad.y;
  ctx.spawn = { x: 0, z: 13, yaw: 0 };
  const sc = world.scenery;
  // dig zone: stakes + tape
  const zx0 = -6, zx1 = 6, zz0 = -22, zz1 = -12;
  ctx.digZone = { x0: zx0, x1: zx1, z0: zz0, z1: zz1 };
  const corners = [[zx0, zz0], [zx1, zz0], [zx1, zz1], [zx0, zz1]];
  const b = sc.b(0, -17);
  for (let k = 0; k < 4; k++) {
    const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4];
    const ay = hf.heightAt(ax, az);
    b.box(0.06, 1.4, 0.06, 0xf2b705, ax, ay + 0.7, az);
    b.box(0.2, 0.12, 0.02, 0xff5a1f, ax, ay + 1.3, az);
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2));
    for (let s = 0; s < n; s++) {
      const mx = ax + ((bx - ax) * (s + 0.5)) / n, mz = az + ((bz - az) * (s + 0.5)) / n;
      const yaw = Math.atan2(-(bz - az), bx - ax);
      b.box(Math.hypot(bx - ax, bz - az) / n, 0.05, 0.015, 0xff6a1a, mx, hf.heightAt(mx, mz) + 1.1, mz, 0, yaw, 0);
    }
  }
  // soil / gravel / sand heaps on the pad
  ctx.heap(-17, -6, 6.5, 3.2, o.heapA ?? MAT.DIRT);
  ctx.heap(19, -8, 5.5, 2.6, o.heapB ?? MAT.GRAVEL);
  ctx.heap(-20, 15, 5, 2.0, o.heapC ?? MAT.SAND);
  ctx.markCircle(0, 0, 40);
  // benchmark pole
  b.cyl(0.04, 0.04, 2.2, 0x777777, 6, 8, hf.heightAt(8, -10) + 1.1, -10);
  b.box(0.18, 0.12, 0.18, 0xe03030, 8, hf.heightAt(8, -10) + 2.2, -10);
}
