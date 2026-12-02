// Ground interaction: bucket digging/pouring, dozer blade, breaker, ripper, auger, compactor and track ruts.
import * as THREE from 'three';
import { MAT, MATS, MAT_COUNT } from './terrain-data.js';
import { clamp, smoothstep, damp, hash01 } from './util.js';

const _M = new THREE.Matrix4();
const _Mi = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

const SIEVE_KEEP = [0.6, 0.4, 0.3, 0.9, 0.08, 0.7, 1, 0.3, 1, 1, 0.1, 0.3, 1, 0.9, 0.3, 1];
const BASE_RATE = 4.6;     // m3/s of dug bank volume for a 20 t machine in soft soil
const MAX_V = 512;
const idxBuf = new Int32Array(MAX_V);
const wantBuf = new Float32Array(MAX_V);
const matBuf = new Uint8Array(MAX_V);

/** Precompute inward half-planes for a convex polygon given as (u,v) points in CCW order. */
function polyEdges(poly) {
  // ensure CCW
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const q = poly[(i + 1) % poly.length]; a += poly[i][0] * q[1] - q[0] * poly[i][1]; }
  const pts = a < 0 ? poly.slice().reverse() : poly;
  const edges = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const ex = q[0] - p[0], ey = q[1] - p[1];
    const l = Math.hypot(ex, ey) || 1;
    // inward (left) normal for CCW
    edges.push([-ey / l, ex / l, p[0], p[1]]);
  }
  return { pts, edges };
}

export class DigSystem {
  /**
   * @param {Heightfield} hf
   * @param {object} fx { dust: PointSystem, sparks: PointSystem, debris: DebrisSystem }
   */
  constructor(hf, fx, palette) {
    this.hf = hf;
    this.fx = fx;
    this.pal = palette; // linear rgb floats per material
    this.load = { total: 0, comp: new Float32Array(MAT_COUNT) };
    this.out = { dig: 0, hard: 0, pour: 0, hammer: 0, hit: 0, rip: 0, drill: 0, compact: 0, blade: 0, hardPen: 0, resist: 0, mat: MAT.DIRT };
    this.events = [];       // {type, x,y,z, mat, power}
    this._hitT = 0;
    this._resist = 0;
    this._rate = 0;
    this._pen = 0;
    this._prev = new Map();
    this.stats = { dug: 0, moved: 0 };
    this.hooks = { onBreak: null, hitBodies: null };
    this.hitTimer = 0;
  }

  setHeightfield(hf) { this.hf = hf; }
  clearLoad() { this.load.total = 0; this.load.comp.fill(0); }
  fillFraction(cap) { return cap > 0 ? clamp(this.load.total / cap, 0, 1.3) : 0; }
  dominantMat() {
    let best = MAT.DIRT, bv = 0;
    for (let i = 0; i < MAT_COUNT; i++) if (this.load.comp[i] > bv) { bv = this.load.comp[i]; best = i; }
    return best;
  }
  pickMat(rnd) {
    const t = this.load.total > 0 ? this.load.comp.reduce((a, b) => a + b, 0) : 0;
    if (t <= 0) return MAT.DIRT;
    let r = rnd * t;
    for (let i = 0; i < MAT_COUNT; i++) { r -= this.load.comp[i]; if (r <= 0) return i; }
    return MAT.DIRT;
  }
  _dust(x, y, z, mat, n, power = 1, up = 1) {
    const dust = this.fx.dust;
    if (!dust) return;
    const m = MATS[mat];
    const k = mat * 3;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = (0.3 + Math.random() * 1.2) * power;
      dust.spawn(x + (Math.random() - 0.5) * 0.4, y + 0.05, z + (Math.random() - 0.5) * 0.4, Math.cos(a) * s, (0.4 + Math.random() * 1.4) * up, Math.sin(a) * s,
        0.8 + Math.random() * 1.1, 0.35 + Math.random() * 0.5, 0.9 + Math.random() * 0.8,
        { r: Math.min(1, this.pal[k] * 1.15 + 0.08), g: Math.min(1, this.pal[k + 1] * 1.15 + 0.08), b: Math.min(1, this.pal[k + 2] * 1.15 + 0.08) },
        0.22 + Math.random() * 0.18, 1.8, 0);
    }
  }

  /** Main entry: call once per frame after the machine kinematics are updated (matrices current). */
  update(dt, machine, ctl, ctx = {}) {
    const o = this.out;
    o.dig = o.hard = o.pour = o.hammer = o.rip = o.drill = o.compact = o.blade = o.hardPen = 0;
    o.hit = Math.max(0, o.hit - dt * 4);
    const att = machine.attachment;
    let resistTarget = 0;
    machine.root.updateMatrixWorld(true);
    // dozer blade always acts
    resistTarget = Math.max(resistTarget, this.stepBlade(dt, machine));
    if (att && att.dig) {
      const t = att.dig.type;
      if (t === 'bucket') resistTarget = Math.max(resistTarget, this.stepBucket(dt, machine, att));
      else if (t === 'hammer') this.stepHammer(dt, machine, att, ctl);
      else if (t === 'ripper') resistTarget = Math.max(resistTarget, this.stepRipper(dt, machine, att));
      else if (t === 'auger') resistTarget = Math.max(resistTarget, this.stepAuger(dt, machine, att, ctl));
      else if (t === 'compactor') this.stepCompactor(dt, machine, att, ctl);
      if (att.dig.type === 'bucket' || att.dig.pours) this.stepPour(dt, machine, att);
      // update bucket heap visual
      if (att.setFill) { const dm = this.dominantMat(); att.setFill(this.fillFraction(att.dig.capacity * machine.S ** 3), this.pal[dm * 3], this.pal[dm * 3 + 1], this.pal[dm * 3 + 2]); }
      // remember matrix for velocities
      att._prevM = att._prevM || new THREE.Matrix4();
      att._prevM.copy((att.digFrame || att.group).matrixWorld);
      att._hasPrev = true;
    }
    machine._prevBladeM = machine._prevBladeM || new THREE.Matrix4();
    if (machine.hasBlade) machine._prevBladeM.copy(machine.blade.matrixWorld);
    // smooth the resistance the machine feels
    machine.s.resist = damp(machine.s.resist, resistTarget, resistTarget > machine.s.resist ? 14 : 5, dt);
    o.resist = machine.s.resist;
    this.stepTracks(dt, machine);
  }

  // ------------------------------------------------------------------ bucket
  _prepEdges(dig) {
    if (!dig._edges) dig._edges = polyEdges(dig.profile);
    return dig._edges;
  }

  /**
   * Cut the terrain with a convex envelope (profile in tool frame). Returns { V, req, pen, hardPen, dir... } via this._cutResult.
   * mode: 'bucket' (volume goes to load, rest pushed) | 'push' (everything is pushed ahead)
   */
  _sweep(dt, M, dig, S, mode, ratePower, att, pushDir) {
    const hf = this.hf, W = hf.W, cellArea = hf.cellArea;
    const { edges, pts } = this._prepEdges(dig);
    const e = M.elements;
    _Mi.copy(M).invert();
    const ei = _Mi.elements;
    const halfW = dig.width / 2;
    // local -> world scale factor (uniform)
    const sc = Math.hypot(e[0], e[1], e[2]);
    // world AABB of envelope
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9, minY = 1e9;
    for (let k = 0; k < pts.length; k++) {
      for (const sx of [-halfW, halfW]) {
        _v.set(sx, pts[k][1], -pts[k][0]).applyMatrix4(M);
        if (_v.x < minX) minX = _v.x; if (_v.x > maxX) maxX = _v.x;
        if (_v.z < minZ) minZ = _v.z; if (_v.z > maxZ) maxZ = _v.z;
        if (_v.y < minY) minY = _v.y;
      }
    }
    const res = this._cut || (this._cut = {});
    res.V = 0; res.req = 0; res.hardPen = 0; res.pen = 0; res.n = 0; res.vLoose = 0; res.hardAvg = 0; res.maxY = -1e9;
    const i0 = Math.max(0, Math.floor((minX - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((maxX - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((minZ - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((maxZ - hf.minZ) * hf.invCell));
    // quick reject: the whole bucket above terrain?
    let maxH = -1e9;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const h = hf.h[j * W + i]; if (h > maxH) maxH = h; }
    if (maxH < minY - 0.02) return res;
    let n = 0, req = 0, hardW = 0;
    const nE = edges.length;
    for (let j = j0; j <= j1; j++) {
      const z = hf.minZ + j * hf.cell;
      for (let i = i0; i <= i1; i++) {
        const x = hf.minX + i * hf.cell;
        const idx = j * W + i;
        const h = hf.h[idx];
        // line in tool-local space: P(t) = P0 + t*D
        const p0x = ei[0] * x + ei[8] * z + ei[12], p0y = ei[1] * x + ei[9] * z + ei[13], p0z = ei[2] * x + ei[10] * z + ei[14];
        const dx = ei[4], dy = ei[5], dz = ei[6];
        let lo = -1e9, hi = 1e9, empty = false;
        // lateral slab |x| <= halfW
        // f1 = halfW - (p0x + t dx) >= 0 ; f2 = halfW + (p0x + t dx) >= 0
        for (let s = 0; s < 2 && !empty; s++) {
          const c0 = s ? halfW + p0x : halfW - p0x, c1 = s ? dx : -dx;
          if (Math.abs(c1) < 1e-6) { if (c0 < 0) empty = true; }
          else { const t = -c0 / c1; if (c1 > 0) { if (t > lo) lo = t; } else if (t < hi) hi = t; }
        }
        if (empty) continue;
        // polygon edges in (u,v) where u = -z_local, v = y_local
        const pu = -p0z, pv = p0y, du = -dz, dv = dy;
        for (let k = 0; k < nE; k++) {
          const E = edges[k];
          const c0 = E[0] * (pu - E[2]) + E[1] * (pv - E[3]);
          const c1 = E[0] * du + E[1] * dv;
          if (Math.abs(c1) < 1e-7) { if (c0 < 0) { empty = true; break; } }
          else { const t = -c0 / c1; if (c1 > 0) { if (t > lo) lo = t; } else if (t < hi) hi = t; }
          if (lo > hi) { empty = true; break; }
        }
        if (empty || lo > hi) continue;
        // t is parameter in tool-local units along local-space image of world-up; convert to world height.
        // world y = t * (1/|D|?)  -> P(t) = Mi*(x,t_w,z) with t_w the world y: D = Mi*(0,1,0) so t IS world y.
        const yLow = lo, yHigh = hi;
        if (h <= yLow + 0.003) continue;
        const target = h > yHigh ? h - (yHigh - yLow) : yLow;
        const want = h - target;
        if (want < 0.002) continue;
        if (yHigh > res.maxY) res.maxY = yHigh;
        const m = hf.surfaceMatIdx(idx);
        const soft = hf.softIdx(idx);
        if (soft < 0.006 || !MATS[m].soft || (dig.maxHard && MATS[m].hard > dig.maxHard)) {
          if (want > res.hardPen) res.hardPen = want;
          continue;
        }
        if (n < MAX_V) { idxBuf[n] = idx; wantBuf[n] = Math.min(want, soft); matBuf[n] = m; n++; req += Math.min(want, soft); hardW += Math.min(want, soft) * MATS[m].hard; }
      }
    }
    res.n = n; res.req = req * hf.cellArea;
    if (!n) return res;
    const hardAvg = hardW / req;
    res.hardAvg = hardAvg;
    const rate = BASE_RATE * ratePower * Math.max(0.05, 1 - hardAvg / 0.78);
    const reqV = res.req;
    let f = Math.min(1, (rate * dt) / reqV);
    // gentle pre-filter: tiny contacts always get cut
    res.f = f;
    let vLoose = 0, vBank = 0, maxPen = 0;
    const comp = this._tmpComp || (this._tmpComp = new Float32Array(MAT_COUNT));
    comp.fill(0);
    let cx = 0, cz = 0, cw = 0, cy = 0;
    for (let k = 0; k < n; k++) {
      const idx = idxBuf[k];
      const h = hf.h[idx];
      const amount = wantBuf[k] * f;
      if (wantBuf[k] - amount > maxPen) maxPen = wantBuf[k] - amount;
      hf.cut(idx, h - amount);
      const A = hf.cellArea;
      const swell = MATS[hf.cutMat].swell;
      const lv = hf.cutLoose * A, bv = hf.cutBank * A;
      vLoose += lv + bv * swell;
      vBank += bv;
      comp[hf.cutLooseMat] += lv; comp[hf.cutMat] += bv * swell;
      const i = idx % W, jj = (idx / W) | 0;
      cx += hf.minX + i * hf.cell; cz += hf.minZ + jj * hf.cell; cy += h; cw++;
    }
    res.vLoose = vLoose; res.vBank = vBank; res.pen = maxPen;
    res.cx = cx / cw; res.cz = cz / cw; res.cy = cy / cw;
    // dirty region + slump
    hf.markDirtyRect(i0, j0, i1, j1);
    hf.queueRect(i0, j0, i1, j1);
    this.stats.dug += vBank;
    res.comp = comp;
    res.mat = matBuf[0];
    return res;
  }

  stepBucket(dt, machine, att) {
    const hf = this.hf, o = this.out;
    const S = machine.S, dig = att.dig;
    const M = (att.digFrame || att.group).matrixWorld;
    const prev = att._hasPrev ? att._prevM : M;
    // velocities at the tip
    const tip = dig.profile[0];
    _v.set(0, tip[1], -tip[0]).applyMatrix4(M);
    _w.set(0, tip[1], -tip[0]).applyMatrix4(prev);
    const vx = (_v.x - _w.x) / dt, vy = (_v.y - _w.y) / dt, vz = (_v.z - _w.z) / dt;
    const speed = Math.hypot(vx, vy, vz);
    // mouth normal in world
    const mo = this._mouth(dig);
    const e = M.elements;
    const sc = Math.hypot(e[0], e[1], e[2]);
    const mx = (e[0] * mo[0] + e[4] * mo[1] + e[8] * mo[2]) / sc, my = (e[1] * mo[0] + e[5] * mo[1] + e[9] * mo[2]) / sc, mz = (e[2] * mo[0] + e[6] * mo[1] + e[10] * mo[2]) / sc;
    // tool axis (pin -> tip) in world
    const tx = (e[4] * tip[1] - e[8] * tip[0]) , ty = (e[5] * tip[1] - e[9] * tip[0]), tz = (e[6] * tip[1] - e[10] * tip[0]);
    const tl = Math.hypot(tx, ty, tz) || 1;
    let scoop = 0.1;
    if (speed > 0.04) {
      const d1 = (vx * mx + vy * my + vz * mz) / speed;
      const d2 = (vx * tx + vy * ty + vz * tz) / (speed * tl);
      scoop = clamp(0.08 + 1.4 * Math.max(d1, d2 * 0.6), 0, 1) * (dig.scoop ?? 1);
    }
    const power = machine.cls.power * (dig.cutPower ?? 1) * (0.6 + 0.4 * S) ;
    const res = this._sweep(dt, M, dig, S, 'bucket', power, att);
    o.hardPen = Math.max(o.hardPen, res.hardPen);
    if (res.hardPen > 0.02) { o.hard = Math.min(1, res.hardPen * 6) * Math.min(1, speed / 1.5 + 0.2); }
    if (res.hardPen > 0.04 && speed > 0.8) this._clang(machine, M, dig, speed);
    let resistance = clamp(res.pen / 0.24, 0, 1) * 0.82;
    if (res.n) {
      o.dig = clamp(res.vBank / (dt * 1.5) * 0.8, 0, 1);
      o.mat = hf.surfaceMatAt(res.cx, res.cz);
      const cap = dig.capacity * S ** 3 * 1.15;
      const room = Math.max(0, cap - this.load.total);
      let take = Math.min(res.vLoose * scoop, room);
      let rest = res.vLoose - take;
      if (take > 0 && res.vLoose > 0) {
        const kf = take / res.vLoose;
        if (dig.sieve) {
          // skeleton bucket: fines fall straight through, rocks and clay stay
          let kept = 0;
          for (let i = 0; i < MAT_COUNT; i++) { const k = res.comp[i] * kf * SIEVE_KEEP[i]; this.load.comp[i] += k; kept += k; }
          const fall = take - kept;
          take = kept;
          if (fall > 1e-5) {
            const n = Math.max(1, Math.round(fall / 0.01));
            for (let q = 0; q < n && this.fx.debris; q++) this.fx.debris.spawnSoil(res.cx + (Math.random() - 0.5) * 0.8, res.cy + 0.3, res.cz + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.4, -0.5, (Math.random() - 0.5) * 0.4, fall / n, this._restMat(res.comp));
          }
        } else for (let i = 0; i < MAT_COUNT; i++) this.load.comp[i] += res.comp[i] * kf;
        this.load.total += take;
      }
      if (rest > 1e-5) {
        // pile what did not fit ahead of / beside the bucket
        let dx = vx, dz = vz;
        const hl = Math.hypot(dx, dz);
        if (hl < 0.05) { const a = Math.random() * 6.283; dx = Math.cos(a); dz = Math.sin(a); } else { dx /= hl; dz /= hl; }
        const hw = dig.width * sc * 0.5;
        const lat = (Math.random() - 0.5) * 2 * hw * 0.6;
        const px = res.cx + dx * (0.55 * S + 0.2) - dz * lat, pz = res.cz + dz * (0.55 * S + 0.2) + dx * lat;
        const mat = this._restMat(res.comp);
        hf.deposit(px, pz, rest, mat);
      }
      // dust + bits
      if (res.vBank > 0) this._dust(res.cx, res.cy, res.cz, o.mat, Math.min(4, 1 + Math.floor(res.vBank * 60)), 0.8);
      if (take + rest > 0.002) this.events.push({ type: 'scrape', x: res.cx, y: res.cy, z: res.cz, mat: o.mat, power: o.dig });
      // when full and still cutting, resistance rises (the bucket is pushing a heap)
      if (room < 0.01) resistance = Math.max(resistance, 0.35 * clamp(speed, 0, 1.5));
    }
    // moving the tip up and out of the ground is never resisted
    if (vy > 0.05) resistance *= 0.12;
    return resistance;
  }

  _restMat(comp) {
    let best = MAT.DIRT, bv = -1;
    for (let i = 0; i < MAT_COUNT; i++) if (comp[i] > bv) { bv = comp[i]; best = i; }
    return best;
  }

  /** mouth outward normal in tool-local coordinates (0, v, -u) */
  _mouth(dig) {
    if (dig._mouth) return dig._mouth;
    const p = dig.profile;
    const T = p[0], R = p[p.length - 1];
    // closing edge R->T ; for a CCW polygon outward = (dy, -dx)
    let ex = T[0] - R[0], ey = T[1] - R[1];
    // determine winding
    let a = 0;
    for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
    let nu = ey, nv = -ex;
    if (a < 0) { nu = -nu; nv = -nv; }
    const l = Math.hypot(nu, nv) || 1;
    dig._mouth = [0, nv / l, -nu / l];
    return dig._mouth;
  }

  stepPour(dt, machine, att) {
    const dig = att.dig;
    if (this.load.total <= 1e-4) { this.out.pour = 0; return; }
    const S = machine.S;
    const M = (att.digFrame || att.group).matrixWorld;
    const mo = this._mouth(dig);
    const e = M.elements;
    const sc = Math.hypot(e[0], e[1], e[2]);
    const my = (e[1] * mo[0] + e[5] * mo[1] + e[9] * mo[2]) / sc;
    const mx = (e[0] * mo[0] + e[4] * mo[1] + e[8] * mo[2]) / sc, mz = (e[2] * mo[0] + e[6] * mo[1] + e[10] * mo[2]) / sc;
    // soil stays in the bucket until the mouth is tipped well past horizontal; a fuller bucket spills earlier
    const cap = dig.capacity * S ** 3;
    const f = cap > 0 ? this.load.total / cap : 1;
    const th = clamp(-0.12 - (1 - Math.min(1, f)) * 0.5 + Math.max(0, f - 1) * 0.6, -0.6, 0.1);
    let k = smoothstep(th + 0.1, th - 0.42, my);
    // the lowest lip of the mouth
    const p = dig.profile;
    const T = p[0], R = p[p.length - 1];
    _v.set(0, T[1], -T[0]).applyMatrix4(M); const tyW = _v.y, txW = _v.x, tzW = _v.z;
    _w.set(0, R[1], -R[0]).applyMatrix4(M); const ryW = _w.y;
    const lip = tyW < ryW ? T : R;
    // while the lip is buried in the ground the terrain supports the load
    const lyW = Math.min(tyW, ryW);
    if (lyW < this.hf.heightAt(tyW < ryW ? txW : _w.x, tyW < ryW ? tzW : _w.z) + 0.03) k *= 0.12;
    if (k <= 0.001) { this.out.pour = 0; return; }
    const qMax = 1.6 * S ** 3 * (dig.pourRate ?? 1);
    let vol = Math.min(this.load.total, qMax * k * dt * (0.4 + 0.6 * Math.min(1, this.load.total / (0.15 * S ** 3 + 0.01))));
    if (vol <= 0) return;
    this.out.pour = k;
    const clod = 0.012 * S ** 3 + 0.004;
    const nClods = Math.max(1, Math.round(vol / clod));
    const per = vol / nClods;
    const prev = att._hasPrev ? att._prevM : M;
    const hw = dig.width * 0.5 * 0.92;
    const deb = this.fx.debris;
    for (let i = 0; i < nClods; i++) {
      const lx = (Math.random() * 2 - 1) * hw;
      _v.set(lx, lip[1], -lip[0]).applyMatrix4(M);
      _w.set(lx, lip[1], -lip[0]).applyMatrix4(prev);
      let vx = (_v.x - _w.x) / dt, vy = (_v.y - _w.y) / dt, vz = (_v.z - _w.z) / dt;
      // spill out along the mouth direction (horizontal part)
      const hl = Math.hypot(mx, mz) || 1;
      const sp = 0.6 + Math.random() * 0.8;
      vx += (mx / hl) * sp + (Math.random() - 0.5) * 0.4; vz += (mz / hl) * sp + (Math.random() - 0.5) * 0.4; vy += (Math.random() - 0.5) * 0.3;
      const mat = this.pickMat(Math.random());
      deb.spawnSoil(_v.x, _v.y, _v.z, clamp(vx, -9, 9), clamp(vy, -9, 9), clamp(vz, -9, 9), per, mat);
    }
    // scale composition
    const kf = (this.load.total - vol) / this.load.total;
    for (let i = 0; i < MAT_COUNT; i++) this.load.comp[i] *= kf;
    this.load.total -= vol;
    this.stats.moved += vol;
    this.events.push({ type: 'pour', power: k });
  }

  _clang(machine, M, dig, speed) {
    if (this._clangT && this._clangT > performance.now() - 220) return;
    this._clangT = performance.now();
    const tip = dig.profile[0];
    _v.set(0, tip[1], -tip[0]).applyMatrix4(M);
    this.events.push({ type: 'clang', x: _v.x, y: _v.y, z: _v.z, power: clamp(speed / 3, 0.2, 1) });
    const sp = this.fx.sparks;
    if (sp) for (let i = 0; i < 10; i++) sp.spawn(_v.x, _v.y, _v.z, (Math.random() - 0.5) * 4, Math.random() * 3 + 1, (Math.random() - 0.5) * 4, 0.35 + Math.random() * 0.3, 0.06, -0.05, { r: 1, g: 0.75, b: 0.3 }, 1, 0.5, 9);
    this.out.hit = 1;
  }

  // ------------------------------------------------------------------- blade
  stepBlade(dt, machine) {
    const hf = this.hf, o = this.out;
    if (!machine.hasBlade || machine.s.blade > 0.18) return 0;
    const blade = machine.blade;
    const M = blade.matrixWorld;
    if (!machine._bladeDig) {
      // slab around the cutting edge in blade frame (u forward = -z)
      machine._bladeDig = { profile: [[1.19, -0.38], [1.69, -0.38], [1.69, 0.34], [1.19, 0.34]], width: 3.0 };
    }
    const dig = machine._bladeDig;
    const res = this._sweep(dt, M, dig, machine.S, 'push', 2.0 * machine.cls.power * (0.6 + 0.4 * machine.S), null);
    o.hardPen = Math.max(o.hardPen, 0); // blade slides over hard ground
    let resist = 0;
    if (res.n) {
      o.blade = clamp(res.vLoose / (dt * 2), 0, 1);
      // push everything ahead in a line along the blade
      const e = M.elements;
      const fx = -e[8], fz = -e[10];
      const fl = Math.hypot(fx, fz) || 1;
      const dx = fx / fl, dz = fz / fl;
      const rx = e[0], rz = e[2];
      const rl = Math.hypot(rx, rz) || 1;
      const hw = 1.5 * machine.S;
      const nP = 3;
      const per = res.vLoose / nP;
      const mat = this._restMat(res.comp);
      const ahead = 1.44 * machine.S + 0.7;   // distance from the blade pivot to the pile
      for (let k = 0; k < nP; k++) {
        const lat = (Math.random() * 2 - 1) * hw * 0.95;
        _v.set(lat / machine.S, 0, 0).applyMatrix4(M);   // point on the pivot line
        hf.deposit(_v.x + dx * ahead, _v.z + dz * ahead, per, mat, 0.45);
      }
      if (res.vBank > 0) this._dust(res.cx, res.cy, res.cz, hf.surfaceMatAt(res.cx, res.cz), 2, 0.6);
      resist = clamp(res.pen / 0.12, 0, 1) * 0.7;
      this.events.push({ type: 'scrape', x: res.cx, y: res.cy, z: res.cz, mat: hf.surfaceMatAt(res.cx, res.cz), power: o.blade });
    }
    return resist;
  }

  // ------------------------------------------------------------------ hammer
  stepHammer(dt, machine, att, ctl) {
    const hf = this.hf, o = this.out, dig = att.dig;
    const active = ctl && ctl.activate > 0.2 && machine.s.engineOn;
    att.state.active = active;
    this.hitTimer -= dt;
    if (!active) { return; }
    o.hammer = 1;
    const M = (att.digFrame || att.group).matrixWorld;
    _v.set(dig.tip[0], dig.tip[1], dig.tip[2]).applyMatrix4(M);
    const interval = 1 / (dig.rate ?? 8);
    const ground = hf.heightAt(_v.x, _v.z);
    const gap = _v.y - ground;
    const touching = gap <= 0.3 * machine.S;      // the chisel slides ~30 cm in its bushing
    att.state.touching = touching;
    att.state.extend = touching ? clamp(gap, 0, 0.3 * machine.S) / machine.S : 0;
    if (this.hitTimer > 0) return;
    this.hitTimer = interval;
    this.events.push({ type: 'hit', x: _v.x, y: _v.y, z: _v.z, power: touching ? 1 : 0.35 });
    machine.s.hammerKick = 1;
    if (!touching) return;
    const idx = hf.nearestIdx(_v.x, _v.z);
    const mat = hf.surfaceMatIdx(idx);
    const m = MATS[mat];
    const x = _v.x, z = _v.z;
    const S = machine.S;
    // damage nearby rigid bodies (boulders etc.)
    if (this.hooks.hitBodies) this.hooks.hitBodies(x, _v.y, z, 0.7 * S, 1 * machine.cls.power);
    const power = machine.cls.power;
    let depth;
    if (m.soft) depth = 0.02;
    else depth = (0.11 - m.hard * 0.07) * power * (0.7 + 0.3 * S);   // harder = slower
    const R = 0.45 * Math.max(S, 0.7);
    this.breakAt(x, z, depth, R, m.soft);
    o.hit = 1;
    this._dust(x, _v.y, z, mat, m.soft ? 3 : 4, 1.1, 1.3);
    // chips and sparks
    const deb = this.fx.debris, sp = this.fx.sparks;
    if (!m.soft) {
      const nChips = 2 + (Math.random() * 3) | 0;
      for (let i = 0; i < nChips; i++) {
        const a = Math.random() * 6.283, s = 1.5 + Math.random() * 3;
        deb.spawnChip(x, _v.y + 0.05, z, Math.cos(a) * s, 2 + Math.random() * 3.5, Math.sin(a) * s, mat, 0.03 + Math.random() * 0.05, 4 + Math.random() * 3);
      }
      if (sp && (mat === MAT.ROCK || mat === MAT.CONCRETE || mat === MAT.SANDSTONE)) {
        for (let i = 0; i < 6; i++) sp.spawn(x, _v.y + 0.05, z, (Math.random() - 0.5) * 5, Math.random() * 3 + 1, (Math.random() - 0.5) * 5, 0.25 + Math.random() * 0.3, 0.05, -0.05, { r: 1, g: 0.8, b: 0.35 }, 1, 0.4, 9);
      }
    }
    if (this.hooks.onBreak) this.hooks.onBreak(x, _v.y, z, mat);
  }

  /** Break hard ground (or pound soft ground) around (x,z). Returns volume of rubble produced. */
  breakAt(x, z, depth, radius, soft = false) {
    const hf = this.hf, W = hf.W;
    radius = Math.max(radius, hf.cell * 1.15);
    const i0 = Math.max(0, Math.floor((x - radius - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((x + radius - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((z - radius - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((z + radius - hf.minZ) * hf.invCell));
    // normalised kernel so each hit removes the same volume regardless of vertex alignment
    const ids = this._bk || (this._bk = new Int32Array(256)), ws = this._bw || (this._bw = new Float32Array(256));
    let n = 0, sumW = 0;
    for (let j = j0; j <= j1 && n < 256; j++) for (let i = i0; i <= i1 && n < 256; i++) {
      const d = Math.hypot(hf.minX + i * hf.cell - x, hf.minZ + j * hf.cell - z);
      if (d > radius) continue;
      const w = Math.pow(1 - d / radius, 1.3);
      ids[n] = j * W + i; ws[n] = w; sumW += w; n++;
    }
    if (sumW <= 0) return 0;
    const vHit = Math.PI * radius * radius * depth * 0.42;
    const scale = vHit / (sumW * hf.cellArea);
    let vol = 0, rubbleMat = MAT.GRAVEL;
    for (let k = 0; k < n; k++) {
      const idx = ids[k];
      const a = Math.min(0.14, scale * ws[k]);
      if (soft) { hf.compact(idx, a * 0.6, 0.4); continue; }
      const h = hf.h[idx];
      let removed = 0, mat = MAT.ROCK;
      const fl = hf.floorIdx(idx);
      if (h - fl < 0.55 && hf.hasPavement(idx) && fl === hf.pt[idx]) {
        // the chisel reaches the pavement through any thin rubble cover
        const dd = Math.min(a, hf.pt[idx] - hf.pb[idx]);
        hf.pt[idx] -= dd; hf.g[idx] -= dd; hf.h[idx] -= dd;
        removed = dd; mat = hf.pmat[idx];
      } else if (h - fl < 0.55 && fl === hf.rk[idx] && !hf.hasPavement(idx)) {
        hf.rk[idx] -= a; hf.g[idx] -= a; hf.h[idx] -= a;
        removed = a; mat = hf.rockMat;
      } else {
        const sm = hf.surfaceMatIdx(idx);
        if (!MATS[sm].soft && h - fl < 0.55) { hf.h[idx] -= a; hf.g[idx] = Math.min(hf.g[idx], hf.h[idx]); removed = a; mat = sm; }
      }
      vol += removed * hf.cellArea * MATS[mat].swell;
      if (removed > 0) rubbleMat = mat;
    }
    if (vol > 0) {
      // rubble thrown out around the crater
      const nr = 4;
      for (let q = 0; q < nr; q++) {
        const a = Math.random() * 6.283, rr = radius * (1.7 + Math.random() * 1.1);
        hf.deposit(x + Math.cos(a) * rr, z + Math.sin(a) * rr, vol * 0.85 / nr, rubbleMat, 0.3);
      }
      this.stats.dug += vol;
    }
    hf.markDirtyRect(i0, j0, i1, j1);
    hf.queueRect(i0, j0, i1, j1);
    return vol;
  }

  // ------------------------------------------------------------------ ripper
  stepRipper(dt, machine, att) {
    const hf = this.hf, o = this.out, dig = att.dig;
    const M = (att.digFrame || att.group).matrixWorld;
    const prev = att._hasPrev ? att._prevM : M;
    _v.set(dig.tip[0], dig.tip[1], dig.tip[2]).applyMatrix4(M);
    _w.set(dig.tip[0], dig.tip[1], dig.tip[2]).applyMatrix4(prev);
    const dist = _v.distanceTo(_w);
    const steps = Math.max(1, Math.ceil(dist / 0.15));
    let resist = 0, any = false;
    const S = machine.S;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const x = _w.x + (_v.x - _w.x) * t, y = _w.y + (_v.y - _w.y) * t, z = _w.z + (_v.z - _w.z) * t;
      const ground = hf.heightAt(x, z);
      if (y >= ground - 0.005) continue;
      const idx = hf.nearestIdx(x, z);
      const mat = hf.surfaceMatIdx(idx);
      const m = MATS[mat];
      const soft = hf.softIdx(idx);
      if (!m.rip || soft < 0.01 && mat !== MAT.ASPHALT && mat !== MAT.SANDSTONE && !hf.hasPavement(idx)) {
        // cannot rip bedrock: it is solid
        o.hardPen = Math.max(o.hardPen, ground - y);
        if (ground - y > 0.04 && dist / dt > 0.6) this._clang(machine, M, { profile: [[dig.tip[2] * -1, dig.tip[1]]] }, dist / dt);
        continue;
      }
      // loosen ground between tip and surface in a small radius
      const R = 0.38 * Math.max(S, 0.7);
      const rate = 2.2 * machine.cls.power * Math.max(0.1, 1 - m.hard * 0.8) * dt;
      const depthTo = ground - y;
      this._rip(x, z, y, R, Math.min(depthTo, rate / steps * 6));
      any = true;
      resist = Math.max(resist, clamp(depthTo / 0.5, 0, 1) * (0.3 + m.hard * 0.7));
    }
    if (any) {
      o.rip = 1; o.dig = 0.7;
      this.events.push({ type: 'scrape', x: _v.x, y: _v.y, z: _v.z, mat: hf.surfaceMatAt(_v.x, _v.z), power: 0.8 });
      this._dust(_v.x, _v.y + 0.1, _v.z, hf.surfaceMatAt(_v.x, _v.z), 1, 0.8);
    }
    return resist;
  }
  _rip(x, z, tipY, R, amount) {
    const hf = this.hf, W = hf.W;
    const i0 = Math.max(0, Math.floor((x - R - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((x + R - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((z - R - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((z + R - hf.minZ) * hf.invCell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = hf.minX + i * hf.cell - x, dz = hf.minZ + j * hf.cell - z;
      const d = Math.hypot(dx, dz);
      if (d > R) continue;
      const w = 1 - d / R;
      const idx = j * W + i;
      // pavement breaks into chunks too
      if (hf.hasPavement(idx) && hf.h[idx] <= hf.pt[idx] + 0.004) {
        const dd = Math.min(amount * w * 0.5, hf.pt[idx] - hf.pb[idx]);
        hf.pt[idx] -= dd; hf.h[idx] -= dd; hf.g[idx] = Math.min(hf.g[idx], hf.h[idx]);
        hf.fill[idx] = hf.pmat[idx];
        continue;
      }
      const gAbove = hf.g[idx] - tipY;
      if (gAbove <= 0 || hf.h[idx] <= hf.floorIdx(idx) + 0.004) continue;
      const a = Math.min(gAbove, amount * w);
      const m = hf.insituMat(idx);
      hf.g[idx] -= a;
      hf.h[idx] += a * (MATS[m].swell - 1);
      if (hf.h[idx] < hf.g[idx]) hf.h[idx] = hf.g[idx];
      hf.fill[idx] = m === MAT.GRASS ? MAT.TOPSOIL : m;
    }
    hf.markDirtyRect(i0, j0, i1, j1);
    hf.queueRect(i0, j0, i1, j1);
  }

  // ------------------------------------------------------------------- auger
  stepAuger(dt, machine, att, ctl) {
    const hf = this.hf, o = this.out, dig = att.dig;
    const spin = ctl ? (ctl.activate > 0.2 ? 1 : 0) + (ctl.aux1 || 0) * 0 : 0;
    att.state.spin = spin;
    if (!spin || !machine.s.engineOn) return 0;
    const M = (att.digFrame || att.group).matrixWorld;
    _v.set(dig.tip[0], dig.tip[1], dig.tip[2]).applyMatrix4(M);
    const S = machine.S, ws = Math.hypot(M.elements[0], M.elements[1], M.elements[2]);
    const R = Math.max(dig.radius * ws, hf.cell * 0.8);
    const idx = hf.nearestIdx(_v.x, _v.z);
    const ground = hf.heightAt(_v.x, _v.z);
    if (_v.y > ground + 0.05) return 0;
    const mat = hf.surfaceMatIdx(idx);
    const m = MATS[mat];
    const soft = hf.softIdx(idx);
    if (!m.soft || soft < 0.01) {
      o.hard = 0.7; o.hardPen = Math.max(o.hardPen, 0.03);
      const sp = this.fx.sparks;
      if (sp && Math.random() < 0.5) sp.spawn(_v.x, _v.y, _v.z, (Math.random() - 0.5) * 3, Math.random() * 2 + 1, (Math.random() - 0.5) * 3, 0.3, 0.05, -0.05, { r: 1, g: 0.8, b: 0.35 }, 1, 0.5, 9);
      return 0.6;
    }
    o.drill = 1; o.dig = 0.6; o.mat = mat;
    // bore: lower terrain inside the circle toward the tip depth, limited by rate
    const rate = 0.9 * machine.cls.power * Math.max(0.15, 1 - m.hard / 0.8) * dt;
    const i0 = Math.max(0, Math.floor((_v.x - R - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((_v.x + R - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((_v.z - R - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((_v.z + R - hf.minZ) * hf.invCell));
    let vol = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = hf.minX + i * hf.cell - _v.x, dz = hf.minZ + j * hf.cell - _v.z;
      if (dx * dx + dz * dz > R * R * 1.1) continue;
      const k = j * hf.W + i;
      const h = hf.h[k];
      const want = Math.min(h - _v.y, rate / Math.max(1e-3, Math.PI * R * R) * 2);
      if (want <= 0) continue;
      hf.cut(k, h - want);
      hf.lock[k] = 1;
      vol += (hf.cutLoose + hf.cutBank * MATS[hf.cutMat].swell) * hf.cellArea;
    }
    if (vol > 0) {
      // spoil ring
      const nR = 6;
      for (let q = 0; q < nR; q++) {
        const a = (q / nR) * 6.283 + Math.random();
        hf.deposit(_v.x + Math.cos(a) * (R + 0.55 * S), _v.z + Math.sin(a) * (R + 0.55 * S), vol / nR, mat, 0.28 * S + 0.12, true);
      }
      const deb = this.fx.debris;
      if (Math.random() < 0.5) { const aa = Math.random() * 6.283, sp = 2.2 + Math.random() * 1.6; deb.spawnSoil(_v.x, ground + 0.1, _v.z, Math.cos(aa) * sp, 2.8, Math.sin(aa) * sp, 0.004, mat, 1, 1); }
      this._dust(_v.x, ground, _v.z, mat, 1, 0.7);
      hf.markDirtyRect(i0, j0, i1, j1); hf.queueRect(i0, j0, i1, j1);
      this.events.push({ type: 'scrape', x: _v.x, y: _v.y, z: _v.z, mat, power: 0.7 });
    }
    return clamp(m.hard * 1.2 + 0.1, 0, 0.8);
  }

  // --------------------------------------------------------------- compactor
  stepCompactor(dt, machine, att, ctl) {
    const hf = this.hf, o = this.out, dig = att.dig;
    const vib = !!(ctl && ctl.activate > 0.2 && machine.s.engineOn);
    att.state.vib = vib;
    if (vib) o.compact = 1;
    const M = (att.digFrame || att.group).matrixWorld;
    const S = machine.S, ws = Math.hypot(M.elements[0], M.elements[1], M.elements[2]);
    const hw = Math.max(dig.w * 0.5 * ws, hf.cell * 0.55), hd = Math.max(dig.d * 0.5 * ws, hf.cell * 0.55);
    _v.set(0, dig.bottom, 0).applyMatrix4(M);
    const e = M.elements;
    const ax = [e[0], e[2]], az = [e[8], e[10]];
    const al = Math.hypot(ax[0], ax[1]) || 1, bl = Math.hypot(az[0], az[1]) || 1;
    const R = Math.hypot(hw, hd);
    const i0 = Math.max(0, Math.floor((_v.x - R - hf.minX) * hf.invCell)), i1 = Math.min(hf.N, Math.ceil((_v.x + R - hf.minX) * hf.invCell));
    const j0 = Math.max(0, Math.floor((_v.z - R - hf.minZ) * hf.invCell)), j1 = Math.min(hf.N, Math.ceil((_v.z + R - hf.minZ) * hf.invCell));
    const yp = _v.y;
    let any = false, hardPen = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = hf.minX + i * hf.cell - _v.x, dz = hf.minZ + j * hf.cell - _v.z;
      const lx = (dx * ax[0] + dz * ax[1]) / (al * al), lz = (dx * az[0] + dz * az[1]) / (bl * bl);
      if (Math.abs(lx) > hw || Math.abs(lz) > hd) continue;
      const k = j * hf.W + i;
      const pen = hf.h[k] - yp;
      if (pen <= 0.003) continue;
      if (hf.softIdx(k) < 0.005) { if (pen > hardPen) hardPen = pen; continue; }
      const loose = hf.h[k] - hf.g[k];
      if (vib && loose > 0.01) {
        // loose fill is compacted into in-situ ground, losing ~22% of its thickness
        const dl = loose * Math.min(1, 3.5 * dt);
        hf.h[k] -= dl * 0.22; hf.g[k] += dl * 0.78;
        hf.rut[k] = Math.min(255, hf.rut[k] + 2);
        any = true;
      }
      const pen2 = hf.h[k] - yp;
      if (pen2 > hardPen) hardPen = pen2;
    }
    o.hardPen = Math.max(o.hardPen, hardPen);
    if (any) {
      hf.markDirtyRect(i0, j0, i1, j1); hf.queueRect(i0, j0, i1, j1);
      this._dust(_v.x, _v.y, _v.z, hf.surfaceMatAt(_v.x, _v.z), 1, 0.7);
    }
  }

  // ------------------------------------------------------------------ tracks
  stepTracks(dt, machine) {
    const s = machine.s, hf = this.hf;
    const spd = Math.abs(s.vL) + Math.abs(s.vR);
    if (spd < 0.05) return;
    const S = machine.S;
    const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
    const gx = (machine.trackDims.gx) * S;
    this._trackT = (this._trackT || 0) + dt;
    let dirty = false;
    let mi = 1e9, mj = 1e9, ma = -1, mb = -1;
    for (const side of [-1, 1]) {
      const v = side < 0 ? s.vL : s.vR;
      if (Math.abs(v) < 0.04) continue;
      for (let k = -4; k <= 4; k++) {
        const lz = (k / 4) * 1.9 * S;
        const lx = side * gx;
        const x = s.x + lx * cy + lz * sy, z = s.z - lx * sy + lz * cy;
        const idx = hf.nearestIdx(x, z);
        const soft = hf.softIdx(idx);
        if (soft < 0.02) continue;
        const mat = hf.surfaceMatIdx(idx);
        const wet = hf.waterLevel > -1000 && hf.h[idx] < hf.waterLevel + 0.6 ? 2.2 : 1;
        const fb = (mat === MAT.MUD || mat === MAT.SAND || mat === MAT.FILL || mat === MAT.SNOW) ? 1.6 : (mat === MAT.ASPHALT || mat === MAT.CONCRETE) ? 0 : 1;
        if (fb === 0) continue;
        const a = hf.compact(idx, Math.abs(v) * dt * 0.012 * fb * wet * Math.min(S, 1.2), 0.07 * wet * fb);
        const i = idx % hf.W, j = (idx / hf.W) | 0;
        if (a > 0 || hf.rut[idx] < 200) { hf.rut[idx] = Math.min(255, hf.rut[idx] + Math.ceil(Math.abs(v) * dt * 90)); dirty = true; if (i < mi) mi = i; if (i > ma) ma = i; if (j < mj) mj = j; if (j > mb) mb = j; }
      }
    }
    if (dirty) hf.markDirtyRect(mi, mj, ma, mb);
    // dust trail
    if (this._trackT > 0.09) {
      this._trackT = 0;
      const mat = hf.surfaceMatAt(s.x, s.z);
      if (MATS[mat].soft || mat === MAT.SAND) {
        for (const side of [-1, 1]) {
          const v = side < 0 ? s.vL : s.vR;
          if (Math.abs(v) < 0.3) continue;
          const lx = side * gx, lz = (v > 0 ? 1.9 : -1.9) * S;
          const x = s.x + lx * cy + lz * sy, z = s.z - lx * sy + lz * cy;
          this._dust(x, hf.heightAt(x, z), z, mat, 1, 0.4, 0.6);
        }
      }
    }
  }
}
