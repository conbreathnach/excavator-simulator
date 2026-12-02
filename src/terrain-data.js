// Heightfield data model: materials, strata, queries and volume-conserving modification (deposit / slump).
// Pure JS - no three.js dependency so it can be unit tested in Node.
import { clamp, hashInt } from './util.js';

export const MAT = {
  GRASS: 0, TOPSOIL: 1, DIRT: 2, CLAY: 3, SAND: 4, GRAVEL: 5, ROCK: 6, MUD: 7,
  ASPHALT: 8, CONCRETE: 9, SNOW: 10, FILL: 11, SANDSTONE: 12, FROZEN: 13, REDSOIL: 14, ICE: 15,
};
export const MAT_COUNT = 16;

// hard: dig hardness 0..1 | tan: in-situ repose (tan of angle) | loose: repose of loose piles | dens: t/m3 |
// swell: bulking factor | soft: diggable with a bucket | rip: rippable | pebbles/grass: decoration densities
// color: default sRGB hex (maps override) | snd: sound class | fric: ground friction for bodies
export const MATS = [
  { id: 'grass',     name: 'Grass',          hard: 0.12, tan: 0.80, loose: 0.75, dens: 1.4, swell: 1.20, soft: true,  rip: true,  pebbles: 0.30, grass: 1.0, color: 0x5d8a3a, snd: 'soil',     fric: 0.75 },
  { id: 'topsoil',   name: 'Topsoil',        hard: 0.15, tan: 0.75, loose: 0.75, dens: 1.3, swell: 1.25, soft: true,  rip: true,  pebbles: 0.55, grass: 0.0, color: 0x4a3626, snd: 'soil',     fric: 0.75 },
  { id: 'dirt',      name: 'Dirt',           hard: 0.22, tan: 0.85, loose: 0.78, dens: 1.6, swell: 1.25, soft: true,  rip: true,  pebbles: 0.80, grass: 0.0, color: 0x7a5a3a, snd: 'soil',     fric: 0.75 },
  { id: 'clay',      name: 'Clay',           hard: 0.50, tan: 1.30, loose: 0.85, dens: 1.9, swell: 1.30, soft: true,  rip: true,  pebbles: 0.35, grass: 0.0, color: 0x9a6b45, snd: 'clay',     fric: 0.70 },
  { id: 'sand',      name: 'Sand',           hard: 0.10, tan: 0.65, loose: 0.62, dens: 1.7, swell: 1.12, soft: true,  rip: true,  pebbles: 0.12, grass: 0.0, color: 0xd9c08a, snd: 'sand',     fric: 0.65 },
  { id: 'gravel',    name: 'Gravel',         hard: 0.28, tan: 0.82, loose: 0.78, dens: 1.9, swell: 1.15, soft: true,  rip: true,  pebbles: 2.20, grass: 0.0, color: 0x8b8680, snd: 'gravel',   fric: 0.80 },
  { id: 'rock',      name: 'Bedrock',        hard: 1.00, tan: 9.00, loose: 0.84, dens: 2.6, swell: 1.55, soft: false, rip: false, pebbles: 0.70, grass: 0.0, color: 0x77736e, snd: 'rock',     fric: 0.85 },
  { id: 'mud',       name: 'Mud',            hard: 0.12, tan: 0.40, loose: 0.35, dens: 1.8, swell: 1.15, soft: true,  rip: true,  pebbles: 0.10, grass: 0.0, color: 0x3c2e22, snd: 'mud',      fric: 0.55 },
  { id: 'asphalt',   name: 'Asphalt',        hard: 0.90, tan: 9.00, loose: 0.84, dens: 2.3, swell: 1.50, soft: false, rip: true,  pebbles: 0.04, grass: 0.0, color: 0x3a3b3e, snd: 'asphalt',  fric: 0.90 },
  { id: 'concrete',  name: 'Concrete',       hard: 1.00, tan: 9.00, loose: 0.84, dens: 2.4, swell: 1.55, soft: false, rip: false, pebbles: 0.05, grass: 0.0, color: 0x9d9d98, snd: 'concrete', fric: 0.90 },
  { id: 'snow',      name: 'Snow',           hard: 0.06, tan: 0.90, loose: 0.80, dens: 0.5, swell: 1.10, soft: true,  rip: true,  pebbles: 0.03, grass: 0.0, color: 0xeef3f8, snd: 'snow',     fric: 0.45 },
  { id: 'fill',      name: 'Loose soil',     hard: 0.08, tan: 0.78, loose: 0.78, dens: 1.5, swell: 1.00, soft: true,  rip: true,  pebbles: 0.90, grass: 0.0, color: 0x6b4f35, snd: 'soil',     fric: 0.70 },
  { id: 'sandstone', name: 'Sandstone',      hard: 0.82, tan: 6.00, loose: 0.84, dens: 2.3, swell: 1.50, soft: false, rip: true,  pebbles: 0.60, grass: 0.0, color: 0xb98b5e, snd: 'rock',     fric: 0.85 },
  { id: 'frozen',    name: 'Frozen ground',  hard: 0.72, tan: 1.50, loose: 0.80, dens: 1.9, swell: 1.35, soft: false, rip: true,  pebbles: 0.50, grass: 0.0, color: 0x5c5148, snd: 'rock',     fric: 0.60 },
  { id: 'redsoil',   name: 'Red soil',       hard: 0.20, tan: 0.80, loose: 0.76, dens: 1.5, swell: 1.22, soft: true,  rip: true,  pebbles: 0.90, grass: 0.0, color: 0x9a4a2c, snd: 'soil',     fric: 0.72 },
  { id: 'ice',       name: 'Ice',            hard: 0.85, tan: 9.00, loose: 0.84, dens: 0.9, swell: 1.30, soft: false, rip: true,  pebbles: 0.00, grass: 0.0, color: 0xbfd9e8, snd: 'rock',     fric: 0.12 },
];

const NONE = -1e4;

export class Heightfield {
  /**
   * @param {number} N      cells per side (multiple of `chunk`)
   * @param {number} size   world size in metres (map spans [-size/2, size/2])
   * @param {number} chunk  cells per render chunk
   */
  constructor(N, size, chunk = 32) {
    this.N = N;
    this.size = size;
    this.cell = size / N;
    this.invCell = N / size;
    this.cellArea = this.cell * this.cell;
    this.W = N + 1;
    this.chunk = chunk;
    this.nChunks = N / chunk;
    this.minX = -size / 2;
    this.minZ = -size / 2;
    const n = this.W * this.W;
    this.h = new Float32Array(n);        // current surface height (ground + loose fill)
    this.h0 = new Float32Array(n);       // original surface height
    this.g = new Float32Array(n);        // in-situ ground height (surface minus loose fill)
    this.rk = new Float32Array(n).fill(-1000);   // bedrock top
    this.pt = new Float32Array(n).fill(NONE);    // pavement top (current)
    this.pb = new Float32Array(n).fill(NONE);    // pavement bottom
    this.pmat = new Uint8Array(n).fill(MAT.ASPHALT);
    this.surf = new Uint8Array(n).fill(MAT.GRASS);
    this.skin = new Uint8Array(n).fill(2);       // depth (0.02 m units) for which `surf` applies
    this.top = new Uint8Array(n).fill(20);       // depth (0.02 m units) where topsoil ends
    this.sub = new Uint8Array(n).fill(MAT.DIRT);
    this.fill = new Uint8Array(n).fill(MAT.FILL);
    this.tint = new Uint8Array(n);
    this.rut = new Uint8Array(n);
    this.lock = new Uint8Array(n);       // 1 = stable bored hole (exempt from slumping until disturbed)
    this.waterLevel = -1e4;
    this.rockMat = MAT.ROCK;
    this.topMat = MAT.TOPSOIL;     // material of the layer between `skin` and `top`
    this.palette = MATS.map((m) => m.color);
    // change tracking
    const nc = this.nChunks * this.nChunks;
    this.chunkVersion = new Uint32Array(nc).fill(1);
    this.dirtyFlag = new Uint8Array(nc);
    this.dirtyList = [];
    this.listeners = [];
    this.version = 1;
    // relaxation (slumping) queue
    this.qMask = (1 << 19) - 1;
    this.queue = new Int32Array(this.qMask + 1);
    this.qHead = 0;
    this.qTail = 0;
    this.inQ = new Uint8Array(n);
    this.relaxActive = 0;
    // statistics
    this.stats = { excavated: 0, placed: 0 };
    for (let i = 0; i < n; i++) this.tint[i] = hashInt(i, 91, 5) & 255;
  }

  idx(i, j) { return j * this.W + i; }
  /** Initialise original-surface arrays from current `h` after generation. */
  finalize() {
    this.h0.set(this.h);
    this.g.set(this.h);
    for (let i = 0; i < this.h.length; i++) {
      if (this.rk[i] > this.h0[i]) this.rk[i] = this.h0[i];
      if (this.pb[i] > NONE) this.pt[i] = this.h0[i];
    }
    this.markAllDirty();
  }
  markAllDirty() {
    this.dirtyList.length = 0;
    for (let c = 0; c < this.dirtyFlag.length; c++) { this.dirtyFlag[c] = 1; this.dirtyList.push(c); this.chunkVersion[c]++; }
    this.version++;
  }

  // ---------------------------------------------------------------- queries
  inside(x, z) { return x > this.minX && z > this.minZ && x < -this.minX && z < -this.minZ; }

  heightAt(x, z) {
    const N = this.N, h = this.h;
    let u = (x - this.minX) * this.invCell, v = (z - this.minZ) * this.invCell;
    if (u < 0) u = 0; else if (u > N) u = N;
    if (v < 0) v = 0; else if (v > N) v = N;
    let i = u | 0, j = v | 0;
    if (i >= N) i = N - 1;
    if (j >= N) j = N - 1;
    const fx = u - i, fz = v - j;
    const k = j * this.W + i;
    const h00 = h[k], h10 = h[k + 1], h01 = h[k + this.W], h11 = h[k + this.W + 1];
    if (fx + fz <= 1) return h00 + fx * (h10 - h00) + fz * (h01 - h00);
    return h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11);
  }
  origHeightAt(x, z) {
    const N = this.N, h = this.h0;
    let u = (x - this.minX) * this.invCell, v = (z - this.minZ) * this.invCell;
    u = clamp(u, 0, N); v = clamp(v, 0, N);
    let i = u | 0, j = v | 0;
    if (i >= N) i = N - 1;
    if (j >= N) j = N - 1;
    const fx = u - i, fz = v - j;
    const k = j * this.W + i;
    const h00 = h[k], h10 = h[k + 1], h01 = h[k + this.W], h11 = h[k + this.W + 1];
    if (fx + fz <= 1) return h00 + fx * (h10 - h00) + fz * (h01 - h00);
    return h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11);
  }
  /** Face normal of the surface triangle under (x,z). Writes into out = [nx,ny,nz]. */
  normalAt(x, z, out) {
    const N = this.N, h = this.h;
    let u = (x - this.minX) * this.invCell, v = (z - this.minZ) * this.invCell;
    u = clamp(u, 0, N); v = clamp(v, 0, N);
    let i = u | 0, j = v | 0;
    if (i >= N) i = N - 1;
    if (j >= N) j = N - 1;
    const fx = u - i, fz = v - j;
    const k = j * this.W + i;
    const h00 = h[k], h10 = h[k + 1], h01 = h[k + this.W], h11 = h[k + this.W + 1];
    let dx, dz;
    if (fx + fz <= 1) { dx = (h10 - h00) * this.invCell; dz = (h01 - h00) * this.invCell; }
    else { dx = (h11 - h01) * this.invCell; dz = (h11 - h10) * this.invCell; }
    const il = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
    out[0] = -dx * il; out[1] = il; out[2] = -dz * il;
    return out;
  }
  /** Smoothed normal from central differences at a grid vertex. */
  vertexNormal(i, j, out, step = 1) {
    const W = this.W, h = this.h, N = this.N;
    const i0 = i - step < 0 ? 0 : i - step, i1 = i + step > N ? N : i + step;
    const j0 = j - step < 0 ? 0 : j - step, j1 = j + step > N ? N : j + step;
    const dx = (h[j * W + i0] - h[j * W + i1]) / ((i1 - i0) * this.cell);
    const dz = (h[j0 * W + i] - h[j1 * W + i]) / ((j1 - j0) * this.cell);
    const il = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
    out[0] = dx * il; out[1] = il; out[2] = dz * il;
    return out;
  }
  slopeAt(x, z) {
    const n = this._n || (this._n = [0, 1, 0]);
    this.normalAt(x, z, n);
    return Math.acos(clamp(n[1], -1, 1));
  }
  nearestIdx(x, z) {
    const i = clamp(Math.round((x - this.minX) * this.invCell), 0, this.N);
    const j = clamp(Math.round((z - this.minZ) * this.invCell), 0, this.N);
    return j * this.W + i;
  }
  floorIdx(idx) {
    const pt = this.pt[idx];
    if (pt > this.pb[idx] + 0.002) return pt > this.rk[idx] ? pt : this.rk[idx];
    return this.rk[idx];
  }
  hasPavement(idx) { return this.pt[idx] > this.pb[idx] + 0.002; }
  softIdx(idx) { const t = this.h[idx] - this.floorIdx(idx); return t > 0 ? t : 0; }
  floorAt(x, z) { return this.floorIdx(this.nearestIdx(x, z)); }

  looseIdx(idx) { const l = this.h[idx] - this.g[idx]; return l > 0 ? l : 0; }
  /** Material exposed at the surface of vertex idx. */
  surfaceMatIdx(idx) {
    const h = this.h[idx];
    const floor = this.floorIdx(idx);
    if (h <= floor + 0.004) return this.hasPavement(idx) && floor === this.pt[idx] ? this.pmat[idx] : this.rockMat;
    if (h - this.g[idx] > 0.025) return this.fill[idx];
    return this.insituMat(idx);
  }
  /** In-situ strata material at the current ground level of vertex idx. */
  insituMat(idx) {
    const d = this.h0[idx] - this.g[idx];
    if (d < -0.03) return this.fill[idx];      // compacted fill above the original ground
    if (d < this.skin[idx] * 0.02) return this.surf[idx];
    if (d < this.top[idx] * 0.02) return this.topMat;
    return this.sub[idx];
  }
  surfaceMatAt(x, z) { return this.surfaceMatIdx(this.nearestIdx(x, z)); }
  slopeLimitIdx(idx) {
    if (this.h[idx] - this.g[idx] > 0.05) return MATS[this.fill[idx]].loose;
    return MATS[this.insituMat(idx)].tan;
  }

  // ----------------------------------------------------------- change tracking
  onChange(cb) { this.listeners.push(cb); }
  /** Mark vertex rect [i0..i1]x[j0..j1] as modified. */
  markDirtyRect(i0, j0, i1, j1) {
    const CS = this.chunk, nc = this.nChunks;
    const c0 = Math.max(0, Math.floor((i0 - 1) / CS)), c1 = Math.min(nc - 1, Math.floor((i1 + 1) / CS));
    const r0 = Math.max(0, Math.floor((j0 - 1) / CS)), r1 = Math.min(nc - 1, Math.floor((j1 + 1) / CS));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const k = r * nc + c;
        this.chunkVersion[k]++;
        if (!this.dirtyFlag[k]) { this.dirtyFlag[k] = 1; this.dirtyList.push(k); }
      }
    }
    this.version++;
    for (let l = 0; l < this.listeners.length; l++) this.listeners[l](i0, j0, i1, j1);
  }
  markDirtyPoint(x, z, r) {
    const i0 = Math.floor((x - r - this.minX) * this.invCell), i1 = Math.ceil((x + r - this.minX) * this.invCell);
    const j0 = Math.floor((z - r - this.minZ) * this.invCell), j1 = Math.ceil((z + r - this.minZ) * this.invCell);
    this.markDirtyRect(clamp(i0, 0, this.N), clamp(j0, 0, this.N), clamp(i1, 0, this.N), clamp(j1, 0, this.N));
  }

  // -------------------------------------------------------------- modification
  queueRelax(idx) {
    if (this.inQ[idx]) return;
    this.inQ[idx] = 1;
    this.queue[this.qTail] = idx;
    this.qTail = (this.qTail + 1) & this.qMask;
  }
  queueRect(i0, j0, i1, j1) {
    i0 = Math.max(0, i0 - 1); j0 = Math.max(0, j0 - 1); i1 = Math.min(this.N, i1 + 1); j1 = Math.min(this.N, j1 + 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.queueRelax(j * this.W + i);
  }
  get relaxPending() { return (this.qTail - this.qHead) & this.qMask; }

  /**
   * Slump over-steep soft material towards its angle of repose. Processes up to `budget` vertices.
   * Volume conserving (material only moves between vertices).
   */
  relax(budget = 3000) {
    const W = this.W, N = this.N, h = this.h, h0 = this.h0, cell = this.cell;
    const diag = cell * 1.4142;
    let minI = 1e9, minJ = 1e9, maxI = -1, maxJ = -1;
    let processed = 0;
    while (processed < budget && this.qHead !== this.qTail) {
      const idx = this.queue[this.qHead];
      this.qHead = (this.qHead + 1) & this.qMask;
      this.inQ[idx] = 0;
      processed++;
      if (this.lock[idx]) continue;
      let soft = h[idx] - this.floorIdx(idx);
      if (soft <= 0.003) continue;
      const i = idx % W, j = (idx / W) | 0;
      const tan = this.slopeLimitIdx(idx);
      if (tan > 5) continue;
      let moved = false;
      for (let dj = -1; dj <= 1 && soft > 0.003; dj++) {
        const jj = j + dj;
        if (jj < 0 || jj > N) continue;
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ii = i + di;
          if (ii < 0 || ii > N) continue;
          const nidx = jj * W + ii;
          if (this.lock[nidx]) continue;
          const dist = di && dj ? diag : cell;
          const d = h[idx] - h[nidx];
          // original relief is considered stable
          const allow = Math.max(tan * dist, (h0[idx] - h0[nidx]) * 1.05 + 0.01);
          if (d > allow + 0.006) {
            let mv = (d - allow) * 0.22;
            if (mv > soft * 0.3) mv = soft * 0.3;
            if (mv < 0.0002) continue;
            // take from the loose layer first, then in-situ ground
            const loose = h[idx] - this.g[idx];
            let srcMat;
            if (loose >= mv) srcMat = this.fill[idx];
            else { srcMat = loose > 0.02 ? this.fill[idx] : this.insituMat(idx); this.g[idx] -= (mv - (loose > 0 ? loose : 0)); }
            h[idx] -= mv; h[nidx] += mv; soft -= mv;
            this.fill[nidx] = srcMat === MAT.GRASS ? MAT.TOPSOIL : srcMat;
            this.queueRelax(nidx);
            moved = true;
            if (ii < minI) minI = ii; if (ii > maxI) maxI = ii;
            if (jj < minJ) minJ = jj; if (jj > maxJ) maxJ = jj;
          }
        }
      }
      if (moved) {
        this.queueRelax(idx);
        if (i < minI) minI = i; if (i > maxI) maxI = i;
        if (j < minJ) minJ = j; if (j > maxJ) maxJ = j;
      }
    }
    if (maxI >= 0) this.markDirtyRect(minI, minJ, maxI, maxJ);
    this.relaxActive = this.relaxPending;
    return processed;
  }

  /**
   * Deposit `vol` m3 of loose material `mat` at (x,z) using a gaussian-ish kernel.
   * @returns {number} the volume actually added
   */
  deposit(x, z, vol, mat = MAT.FILL, sigma = 0, protect = false) {
    if (vol <= 0) return 0;
    const cell = this.cell, W = this.W;
    if (!sigma) sigma = Math.max(0.45 * cell, 0.12 * Math.cbrt(vol) * 2);
    const rad = Math.ceil((sigma * 2.2) * this.invCell);
    const ci = Math.round((x - this.minX) * this.invCell), cj = Math.round((z - this.minZ) * this.invCell);
    const i0 = Math.max(0, ci - rad), i1 = Math.min(this.N, ci + rad);
    const j0 = Math.max(0, cj - rad), j1 = Math.min(this.N, cj + rad);
    const inv2s2 = 1 / (2 * sigma * sigma);
    let sumW = 0;
    const landsInHole = !protect && this.lock[this.nearestIdx(x, z)] === 1;
    const ws = this._ws || (this._ws = new Float32Array(1024));
    let n = 0;
    for (let j = j0; j <= j1; j++) {
      const dz = this.minZ + j * cell - z;
      for (let i = i0; i <= i1; i++) {
        const dx = this.minX + i * cell - x;
        let w = Math.exp(-(dx * dx + dz * dz) * inv2s2);
        if (this.lock[j * W + i]) { if (landsInHole) this.lock[j * W + i] = 0; else w = 0; }
        ws[n++] = w; sumW += w;
        if (n >= 1024) break;
      }
      if (n >= 1024) break;
    }
    if (sumW <= 1e-9) return 0;
    const scale = vol / (sumW * this.cellArea);
    n = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const w = ws[n++];
        const k = j * W + i;
        if (w <= 0) continue;
        this.h[k] += w * scale;
        if (w / sumW > 0.12 || w > 0.5) this.fill[k] = mat;
        this.queueRelax(k);
        if (n >= 1024) break;
      }
      if (n >= 1024) break;
    }
    this.stats.placed += vol;
    this.markDirtyRect(i0, j0, i1, j1);
    return vol;
  }

  /**
   * Lower the surface at vertex idx to `target` (never below the hard floor). Removes loose fill first, then in-situ ground.
   * Results are left in this.cutLoose / this.cutBank (m of height) and this.cutMat (material of in-situ part).
   * @returns total height removed (m)
   */
  cut(idx, target) {
    const floor = this.floorIdx(idx);
    if (target < floor) target = floor;
    const h = this.h[idx];
    if (target >= h) { this.cutLoose = 0; this.cutBank = 0; return 0; }
    this.lock[idx] = 0;
    const g = this.g[idx];
    const loose = h - g > 0 ? h - g : 0;
    const tot = h - target;
    const dl = tot < loose ? tot : loose;
    this.cutLoose = dl;
    this.cutBank = tot - dl;
    this.cutLooseMat = this.fill[idx];
    this.cutMat = this.cutBank > 0 ? this.insituMat(idx) : MAT.DIRT;
    this.h[idx] = target;
    if (this.g[idx] > target) this.g[idx] = target;
    this.stats.excavated += tot * this.cellArea;
    return tot;
  }
  /** Compact the surface (tracks, plates): squash loose fill / soft ground by up to `amount` metres. Returns amount compressed. */
  compact(idx, amount, maxDepth = 0.12) {
    const soft = this.softIdx(idx);
    if (soft <= 0.01) return 0;
    // never compress more than maxDepth below the original surface
    let a = Math.min(amount, soft * 0.5, Math.max(0, this.h[idx] - (this.h0[idx] - maxDepth)));
    if (a <= 0) return 0;
    this.h[idx] -= a;
    if (this.g[idx] > this.h[idx]) this.g[idx] = this.h[idx];
    return a;
  }

  /** Total soil volume above the original surface minus below (net change), for debugging/stats. */
  netVolume() {
    let s = 0;
    for (let i = 0; i < this.h.length; i++) s += this.h[i] - this.h0[i];
    return s * this.cellArea;
  }

  /** Raycast against the surface. Returns distance t or -1. dir must be normalised. */
  raycast(ox, oy, oz, dx, dy, dz, maxT = 200) {
    let t = 0;
    const step = this.cell * 0.6;
    let prevAbove = oy > this.heightAt(ox, oz);
    if (!prevAbove) return 0;
    let px = ox, py = oy, pz = oz;
    for (; t < maxT; t += step) {
      const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
      if (!this.inside(x, z)) { if (t > 0 && y < -50) break; }
      const hh = this.heightAt(x, z);
      if (y <= hh) {
        // refine
        let a = Math.max(0, t - step), b = t;
        for (let k = 0; k < 8; k++) {
          const m = (a + b) * 0.5;
          if (oy + dy * m <= this.heightAt(ox + dx * m, oz + dz * m)) b = m; else a = m;
        }
        return (a + b) * 0.5;
      }
      px = x; py = y; pz = z;
    }
    return -1;
  }
}
