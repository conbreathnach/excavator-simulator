// Lightweight rigid-body physics: bodies are compounds of spheres colliding with the deformable heightfield,
// static OBB/capsule/sphere colliders and kinematic OBBs (the machine). Sequential-impulse solver with friction + sleeping.
import { MATS } from './terrain-data.js';
import { clamp } from './util.js';

const GRAV = 9.81;

export function quatToMat(q, m) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  m[0] = 1 - 2 * (yy + zz); m[1] = 2 * (xy - wz); m[2] = 2 * (xz + wy);
  m[3] = 2 * (xy + wz); m[4] = 1 - 2 * (xx + zz); m[5] = 2 * (yz - wx);
  m[6] = 2 * (xz - wy); m[7] = 2 * (yz + wx); m[8] = 1 - 2 * (xx + yy);
}

/** Sphere compounds approximating common shapes. Returns Float32Array [x,y,z,r,...] and inertia box dims. */
export const Shapes = {
  sphere(r) { return { s: [0, 0, 0, r], hx: r, hy: r, hz: r }; },
  box(hx, hy, hz, rScale = 0.4) {
    const r = Math.max(0.03, Math.min(hx, hy, hz) * rScale);
    const s = [];
    const ax = Math.max(0, hx - r), ay = Math.max(0, hy - r), az = Math.max(0, hz - r);
    const nx = Math.max(1, Math.ceil((2 * ax) / (r * 2.4))), ny = Math.max(1, Math.ceil((2 * ay) / (r * 2.4))), nz = Math.max(1, Math.ceil((2 * az) / (r * 2.4)));
    const seen = new Set();
    const add = (x, y, z) => { const k = x.toFixed(3) + y.toFixed(3) + z.toFixed(3); if (!seen.has(k)) { seen.add(k); s.push(x, y, z, r); } };
    // corners
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) add(sx * ax, sy * ay, sz * az);
    // subdivide along long edges
    for (const sy of [-1, 1]) for (const sz of [-1, 1]) for (let i = 1; i < nx; i++) add(-ax + (2 * ax * i) / nx, sy * ay, sz * az);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let j = 1; j < ny; j++) add(sx * ax, -ay + (2 * ay * j) / ny, sz * az);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (let k = 1; k < nz; k++) add(sx * ax, sy * ay, -az + (2 * az * k) / nz);
    // bottom/top face centres for big faces (keeps pallets from sagging)
    if (nx > 1 && nz > 1) for (const sy of [-1, 1]) for (let i = 1; i < nx; i++) for (let k = 1; k < nz; k++) add(-ax + (2 * ax * i) / nx, sy * ay, -az + (2 * az * k) / nz);
    return { s, hx, hy, hz };
  },
  /** Upright cylinder (barrel) with flat ends. */
  cylY(rad, hh) {
    const r = Math.min(rad * 0.45, hh * 0.9);
    const s = [];
    const rr = rad - r;
    for (const y of [-hh + r, hh - r]) {
      s.push(0, y, 0, r);
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; s.push(Math.cos(a) * rr, y, Math.sin(a) * rr, r); }
    }
    if (hh > rad * 1.8) { for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; s.push(Math.cos(a) * rr, 0, Math.sin(a) * rr, r); } }
    return { s, hx: rad, hy: hh, hz: rad };
  },
  /** Long cylinder along an axis (pipe / log): row of spheres. */
  cylAxis(rad, hl, axis = 'x') {
    const s = [];
    const n = Math.max(2, Math.ceil((hl * 2) / (rad * 1.3)));
    for (let i = 0; i < n; i++) {
      const t = -hl + rad + ((2 * hl - 2 * rad) * i) / (n - 1);
      if (axis === 'x') s.push(t, 0, 0, rad); else if (axis === 'z') s.push(0, 0, t, rad); else s.push(0, t, 0, rad);
    }
    return { s, hx: axis === 'x' ? hl : rad, hy: axis === 'y' ? hl : rad, hz: axis === 'z' ? hl : rad };
  },
};

const RING_C = [], RING_S = [];
for (let k = 0; k < 8; k++) { RING_C.push(Math.cos(k * 0.7854)); RING_S.push(Math.sin(k * 0.7854)); }

export class Body {
  constructor(shape, mass, opts = {}) {
    this.shape = shape;
    const s = shape.s;
    this.n = s.length / 4;
    this.sph = new Float32Array(s);
    this.wc = new Float32Array(this.n * 3);
    this.mass = mass; this.invMass = 1 / mass;
    // box inertia approximation
    const { hx, hy, hz } = shape;
    const Ix = (mass / 3) * (hy * hy + hz * hz), Iy = (mass / 3) * (hx * hx + hz * hz), Iz = (mass / 3) * (hx * hx + hy * hy);
    this.iix = 1 / Ix; this.iiy = 1 / Iy; this.iiz = 1 / Iz;
    this.p = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.v = [0, 0, 0]; this.w = [0, 0, 0];
    this.R = new Float32Array(9); this.R[0] = this.R[4] = this.R[8] = 1;
    this.restitution = opts.restitution ?? 0.15;
    this.friction = opts.friction ?? 0.65;
    this.rollDamp = opts.rollDamp ?? 0.4;   // small viscous term
    this.rollK = opts.rollK ?? 0.25;        // constant rolling-resistance coefficient (tan of the slope a body can rest on)
    this.kind = opts.kind || 'prop';
    this.asleep = false; this.sleepT = 0;
    this.fixed = false;          // embedded / frozen in place until freed
    this.grabbed = false;
    this.radius = 0;
    for (let i = 0; i < this.n; i++) this.radius = Math.max(this.radius, Math.hypot(s[i * 4], s[i * 4 + 1], s[i * 4 + 2]) + s[i * 4 + 3]);
    this.hp = opts.hp ?? 0;
    this.user = opts.user || {};
    this.id = 0;
    this.alive = true;
    this.vol = opts.vol ?? 0;
    this.moved = true;
  }
  setPose(x, y, z, q) {
    this.p[0] = x; this.p[1] = y; this.p[2] = z;
    if (q) { this.q[0] = q[0]; this.q[1] = q[1]; this.q[2] = q[2]; this.q[3] = q[3]; }
    quatToMat(this.q, this.R);
    this.moved = true;
  }
  wake() { if (this.asleep) { this.asleep = false; this.sleepT = 0; } this.sleepT = 0; }
}

class Contact {
  constructor() { this.a = null; this.b = null; this.nx = 0; this.ny = 1; this.nz = 0; this.px = 0; this.py = 0; this.pz = 0; this.depth = 0; this.kx = 0; this.ky = 0; this.kz = 0; this.mu = 0.6; this.e = 0; this.jn = 0; this.j1 = 0; this.j2 = 0; this.bounce = 0; this.K = 1; this.Kt = 1; this.t1x = 0; this.t1y = 0; this.t1z = 0; this.t2x = 0; this.t2y = 0; this.t2z = 0; this.rax = 0; this.ray = 0; this.raz = 0; this.rbx = 0; this.rby = 0; this.rbz = 0; this.terrain = false; this.rad = 0.3; }
}

export class Physics {
  constructor(hf) {
    this.hf = hf;
    this.gravity = GRAV;
    this.bodies = [];
    this.nextId = 1;
    this.contacts = [];
    this.nc = 0;
    this.iter = 6;
    this.kin = [];             // kinematic OBBs
    this.kinDt = 1 / 60;
    // statics
    this.cellS = 8;
    this.sGrid = new Map();
    this.sObb = []; this.sCap = []; this.sSph = [];
    this.hash = new Map();     // dynamic broadphase (rebuilt each substep)
    this.tmpN = [0, 1, 0];
    this.stats = { awake: 0, contacts: 0 };
    this.onBodyHit = null;
    this._sb = null; this._scx = this._scy = this._scz = this._sr = 0;
    this._staticCb = (kind, o) => this._sphereStatic(this._sb, this._scx, this._scy, this._scz, this._sr, kind, o);
    this.groundFric = (x, z) => MATS[hf.surfaceMatAt(x, z)].fric;
    hf.onChange((i0, j0, i1, j1) => this._terrainChanged(i0, j0, i1, j1));
    this._pendingWake = [];
  }

  // -------------------------------------------------------------- statics
  _cellKey(cx, cz) { return cx * 73856093 ^ cz * 19349663; }
  _addStatic(kind, idx, minx, minz, maxx, maxz) {
    const S = this.cellS;
    const c0 = Math.floor(minx / S), c1 = Math.floor(maxx / S), r0 = Math.floor(minz / S), r1 = Math.floor(maxz / S);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const k = this._cellKey(c, r);
      let arr = this.sGrid.get(k);
      if (!arr) this.sGrid.set(k, (arr = []));
      arr.push(kind, idx);
    }
  }
  /** Oriented box. rot = yaw about Y (radians) or full 3x3 axes array (column vectors ax,ay,az). */
  addStaticBox(cx, cy, cz, hx, hy, hz, yaw = 0, tag = null) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    // axes in world: ax = (c,0,-s) ; ay = (0,1,0) ; az = (s,0,c)
    const o = { cx, cy, cz, ax: [c, 0, -s], ay: [0, 1, 0], az: [s, 0, c], hx, hy, hz, tag };
    const ext = Math.abs(c) * hx + Math.abs(s) * hz, ext2 = Math.abs(s) * hx + Math.abs(c) * hz;
    o.minx = cx - ext; o.maxx = cx + ext; o.minz = cz - ext2; o.maxz = cz + ext2;
    this.sObb.push(o);
    this._addStatic(0, this.sObb.length - 1, o.minx, o.minz, o.maxx, o.maxz);
    return o;
  }
  addStaticCapsule(ax, ay, az, bx, by, bz, r, tag = null) {
    const o = { ax, ay, az, bx, by, bz, r, tag, minx: Math.min(ax, bx) - r, maxx: Math.max(ax, bx) + r, minz: Math.min(az, bz) - r, maxz: Math.max(az, bz) + r };
    this.sCap.push(o);
    this._addStatic(1, this.sCap.length - 1, o.minx, o.minz, o.maxx, o.maxz);
    return o;
  }
  addStaticSphere(x, y, z, r, tag = null) {
    const o = { x, y, z, r, tag, active: true };
    this.sSph.push(o);
    this._addStatic(2, this.sSph.length - 1, x - r, z - r, x + r, z + r);
    return o;
  }
  clearStatics() { this.sGrid.clear(); this.sObb.length = 0; this.sCap.length = 0; this.sSph.length = 0; }

  /** Visit static collider candidates overlapping an AABB in xz. cb(kind, obj). */
  queryStatics(minx, minz, maxx, maxz, cb) {
    const S = this.cellS;
    const c0 = Math.floor(minx / S), c1 = Math.floor(maxx / S), r0 = Math.floor(minz / S), r1 = Math.floor(maxz / S);
    const seen = (this._seen = (this._seen || 0) + 1);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const arr = this.sGrid.get(this._cellKey(c, r));
      if (!arr) continue;
      for (let i = 0; i < arr.length; i += 2) {
        const kind = arr[i], idx = arr[i + 1];
        const o = kind === 0 ? this.sObb[idx] : kind === 1 ? this.sCap[idx] : this.sSph[idx];
        if (o.removed) continue;
        if (o._seen === seen) continue;
        o._seen = seen;
        cb(kind, o);
      }
    }
  }

  // --------------------------------------------------------------- bodies
  addBody(body, x, y, z, q) {
    body.id = this.nextId++;
    body.setPose(x, y, z, q);
    this.bodies.push(body);
    this._updateWC(body);
    return body;
  }
  removeBody(b) {
    b.alive = false;
    const i = this.bodies.indexOf(b);
    if (i >= 0) { this.bodies[i] = this.bodies[this.bodies.length - 1]; this.bodies.pop(); }
  }
  _updateWC(b) {
    const R = b.R, p = b.p, sph = b.sph, wc = b.wc;
    for (let i = 0; i < b.n; i++) {
      const x = sph[i * 4], y = sph[i * 4 + 1], z = sph[i * 4 + 2];
      wc[i * 3] = p[0] + R[0] * x + R[1] * y + R[2] * z;
      wc[i * 3 + 1] = p[1] + R[3] * x + R[4] * y + R[5] * z;
      wc[i * 3 + 2] = p[2] + R[6] * x + R[7] * y + R[8] * z;
    }
  }
  wakeRegion(x0, z0, x1, z1) {
    for (const b of this.bodies) {
      if (!b.asleep || b.grabbed) continue;
      const p = b.p, r = b.radius;
      if (p[0] + r < x0 || p[0] - r > x1 || p[2] + r < z0 || p[2] - r > z1) continue;
      b.wake();
    }
  }
  _terrainChanged(i0, j0, i1, j1) {
    const hf = this.hf;
    this._pendingWake.push(hf.minX + i0 * hf.cell - 0.3, hf.minZ + j0 * hf.cell - 0.3, hf.minX + i1 * hf.cell + 0.3, hf.minZ + j1 * hf.cell + 0.3);
  }

  // ------------------------------------------------------------- kinematics
  /** Register / update kinematic OBB number `i`. Axes are world-space unit vectors. */
  setKinematic(i, cx, cy, cz, a0, a1, a2, a3, a4, a5, a6, a7, a8, hx, hy, hz) {
    let k = this.kin[i];
    if (!k) { k = this.kin[i] = { c: [cx, cy, cz], a: [a0, a1, a2, a3, a4, a5, a6, a7, a8], pc: [cx, cy, cz], pa: [a0, a1, a2, a3, a4, a5, a6, a7, a8], h: [hx, hy, hz], on: true }; return; }
    for (let j = 0; j < 3; j++) k.pc[j] = k.c[j];
    for (let j = 0; j < 9; j++) k.pa[j] = k.a[j];
    k.c[0] = cx; k.c[1] = cy; k.c[2] = cz;
    k.a[0] = a0; k.a[1] = a1; k.a[2] = a2; k.a[3] = a3; k.a[4] = a4; k.a[5] = a5; k.a[6] = a6; k.a[7] = a7; k.a[8] = a8;
    k.h[0] = hx; k.h[1] = hy; k.h[2] = hz;
    k.on = true;
  }
  kinSnap(i) { const k = this.kin[i]; if (!k) return; for (let j = 0; j < 3; j++) k.pc[j] = k.c[j]; for (let j = 0; j < 9; j++) k.pa[j] = k.a[j]; }

  // ------------------------------------------------------------------ step
  step(dt) {
    // process pending terrain wakes
    const pw = this._pendingWake;
    for (let i = 0; i < pw.length; i += 4) this.wakeRegion(pw[i], pw[i + 1], pw[i + 2], pw[i + 3]);
    pw.length = 0;
    this.kinDt = Math.max(dt, 1e-3);
    // wake bodies near moving kinematics
    for (const k of this.kin) {
      if (!k || !k.on) continue;
      const mv = Math.abs(k.c[0] - k.pc[0]) + Math.abs(k.c[1] - k.pc[1]) + Math.abs(k.c[2] - k.pc[2]);
      k.moving = mv > 1e-4;
      const R = Math.hypot(k.h[0], k.h[1], k.h[2]) + 0.5;
      k.R = R;
      if (k.moving) {
        for (const b of this.bodies) {
          if (!b.asleep || b.grabbed) continue;
          const dx = b.p[0] - k.c[0], dy = b.p[1] - k.c[1], dz = b.p[2] - k.c[2];
          const rr = R + b.radius;
          if (dx * dx + dy * dy + dz * dz < rr * rr) b.wake();
        }
      }
    }
    let n = Math.max(1, Math.min(4, Math.ceil(dt / (1 / 100))));
    const h = dt / n;
    for (let s = 0; s < n; s++) this._substep(h);
    for (const k of this.kin) if (k) this.kinSnap2(k);
  }
  kinSnap2(k) { /* keep previous pose for velocity until next setKinematic */ }

  _substep(dt) {
    const bodies = this.bodies, hf = this.hf;
    let awake = 0;
    // integrate velocities
    for (let bi = 0; bi < bodies.length; bi++) {
      const b = bodies[bi];
      if (b.asleep || b.fixed || b.grabbed) continue;
      awake++;
      b.v[1] -= this.gravity * dt;
      const ld = Math.exp(-0.05 * dt);
      b.v[0] *= ld; b.v[1] *= ld; b.v[2] *= ld;
      const ad = Math.exp(-0.2 * dt);
      b.w[0] *= ad; b.w[1] *= ad; b.w[2] *= ad;
      this._updateWC(b);
    }
    this.stats.awake = awake;
    this.nc = 0;
    if (awake === 0) { this.stats.contacts = 0; return; }      // everything is asleep: nothing to collide or integrate
    // broadphase over awake bodies' spheres + all bodies (for wake propagation)
    const hash = this.hash;
    hash.clear();
    const CS = 1.6;
    for (let bi = 0; bi < bodies.length; bi++) {
      const b = bodies[bi];
      if (b.fixed && !b.fixedCollide) continue;
      for (let i = 0; i < b.n; i++) {
        const x = b.wc[i * 3], z = b.wc[i * 3 + 2];
        if (b.asleep || b.fixed || b.grabbed) { if (!b._wcInit) this._updateWC(b); }
        const key = (Math.floor(x / CS) * 73856093) ^ (Math.floor(z / CS) * 19349663);
        let arr = hash.get(key);
        if (!arr) hash.set(key, (arr = []));
        arr.push(bi, i);
      }
      b._wcInit = true;
    }
    for (let bi = 0; bi < bodies.length; bi++) {
      const b = bodies[bi];
      if (b.asleep || b.fixed || b.grabbed) continue;
      this._collectBody(b, bi, CS);
    }
    this.stats.contacts = this.nc;
    this._solve(dt);
    // integrate positions
    for (let bi = 0; bi < bodies.length; bi++) {
      const b = bodies[bi];
      if (b.asleep || b.fixed || b.grabbed) continue;
      const v = b.v, w = b.w, p = b.p;
      const sp = Math.hypot(v[0], v[1], v[2]);
      if (sp > 45) { const k = 45 / sp; v[0] *= k; v[1] *= k; v[2] *= k; }
      const ws = Math.hypot(w[0], w[1], w[2]);
      if (ws > 30) { const k = 30 / ws; w[0] *= k; w[1] *= k; w[2] *= k; }
      p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
      const q = b.q;
      const hx = w[0] * dt * 0.5, hy = w[1] * dt * 0.5, hz = w[2] * dt * 0.5;
      const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
      q[0] += hx * qw + hy * qz - hz * qy;
      q[1] += hy * qw + hz * qx - hx * qz;
      q[2] += hz * qw + hx * qy - hy * qx;
      q[3] += -hx * qx - hy * qy - hz * qz;
      const l = 1 / Math.hypot(q[0], q[1], q[2], q[3]);
      q[0] *= l; q[1] *= l; q[2] *= l; q[3] *= l;
      quatToMat(q, b.R);
      b.moved = true;
      // keep inside map
      const lim = hf.size / 2 - 1;
      if (p[0] < -lim) { p[0] = -lim; v[0] = Math.abs(v[0]) * 0.3; } else if (p[0] > lim) { p[0] = lim; v[0] = -Math.abs(v[0]) * 0.3; }
      if (p[2] < -lim) { p[2] = -lim; v[2] = Math.abs(v[2]) * 0.3; } else if (p[2] > lim) { p[2] = lim; v[2] = -Math.abs(v[2]) * 0.3; }
      if (p[1] < -200) { p[1] = hf.heightAt(p[0], p[2]) + 2; v[0] = v[1] = v[2] = 0; }
      // sleep
      if (b.inContact && sp < 0.12 && ws < 0.25) {
        b.sleepT += dt;
        if (b.sleepT > 0.5) { b.asleep = true; v[0] = v[1] = v[2] = 0; w[0] = w[1] = w[2] = 0; }
      } else b.sleepT = 0;
      b.inContact = false;
    }
  }

  _newContact() {
    let c = this.contacts[this.nc];
    if (!c) c = this.contacts[this.nc] = new Contact();
    this.nc++;
    c.jn = c.j1 = c.j2 = 0; c.b = null; c.kx = c.ky = c.kz = 0; c.terrain = false;
    return c;
  }

  _collectBody(b, bi, CS) {
    const hf = this.hf;
    const wc = b.wc, sph = b.sph;
    const n3 = this.tmpN;
    for (let i = 0; i < b.n; i++) {
      const cx = wc[i * 3], cy = wc[i * 3 + 1], cz = wc[i * 3 + 2], r = sph[i * 4 + 3];
      // terrain
      const hh = hf.heightAt(cx, cz);
      if (cy - r < hh + 0.4) {
        hf.normalAt(cx, cz, n3);
        const d = (cy - hh) * n3[1];
        let best = null;
        if (d < r) {
          const c = this._newContact();
          c.a = b; c.nx = n3[0]; c.ny = n3[1]; c.nz = n3[2];
          c.px = cx - n3[0] * r; c.py = cy - n3[1] * r; c.pz = cz - n3[2] * r;
          c.depth = r - d; c.terrain = true; c.rad = r;
          c.mu = Math.sqrt(b.friction * this.groundFric(cx, cz)); c.e = b.restitution * 0.7;
          best = c;
        }
        // ring probes for steep walls
        let added = 0;
        for (let k = 0; k < 8 && added < 2; k++) {
          const px = cx + RING_C[k] * r * 0.9, pz = cz + RING_S[k] * r * 0.9;
          const py = hf.heightAt(px, pz);
          if (py < cy - r * 0.35) continue;
          const dx = cx - px, dy = cy - py, dz = cz - pz;
          const dist = Math.hypot(dx, dy, dz);
          if (dist >= r || dist < 1e-5) continue;
          const nx = dx / dist, ny = dy / dist, nz = dz / dist;
          if (best && nx * best.nx + ny * best.ny + nz * best.nz > 0.92) continue;
          const c = this._newContact();
          c.a = b; c.nx = nx; c.ny = ny; c.nz = nz;
          c.px = px; c.py = py; c.pz = pz; c.depth = r - dist; c.terrain = true; c.rad = r;
          c.mu = Math.sqrt(b.friction * this.groundFric(cx, cz)); c.e = b.restitution * 0.7;
          added++;
        }
        if (best || added) b.inContact = true;
      }
      // statics (the callback is allocated once; its inputs travel in fields)
      this._sb = b; this._scx = cx; this._scy = cy; this._scz = cz; this._sr = r;
      this.queryStatics(cx - r, cz - r, cx + r, cz + r, this._staticCb);
      // kinematics
      for (let ki = 0; ki < this.kin.length; ki++) {
        const k = this.kin[ki];
        if (!k || !k.on) continue;
        const dx = cx - k.c[0], dy = cy - k.c[1], dz = cz - k.c[2];
        if (dx * dx + dy * dy + dz * dz > (k.R + r) * (k.R + r)) continue;
        this._sphereObb(b, cx, cy, cz, r, k, true);
      }
      // other bodies
      const cxk = Math.floor(cx / CS), czk = Math.floor(cz / CS);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        const arr = this.hash.get(((cxk + ox) * 73856093) ^ ((czk + oz) * 19349663));
        if (!arr) continue;
        for (let m = 0; m < arr.length; m += 2) {
          const ob = this.bodies[arr[m]];
          if (ob === b || !ob || (ob.id < b.id && !ob.asleep && !ob.fixed && !ob.grabbed)) continue; // pair once among awake
          const j = arr[m + 1];
          const ox2 = ob.wc[j * 3], oy2 = ob.wc[j * 3 + 1], oz2 = ob.wc[j * 3 + 2], r2 = ob.sph[j * 4 + 3];
          const dx = cx - ox2, dy = cy - oy2, dz = cz - oz2;
          const rr = r + r2;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= rr * rr || d2 < 1e-10) continue;
          const dist = Math.sqrt(d2);
          const c = this._newContact();
          c.a = b; c.b = (ob.asleep || ob.fixed || ob.grabbed) ? (ob.asleep ? ob : null) : ob;
          if (ob.asleep) ob.wake();
          c.nx = dx / dist; c.ny = dy / dist; c.nz = dz / dist;
          c.px = cx - c.nx * r; c.py = cy - c.ny * r; c.pz = cz - c.nz * r;
          c.depth = rr - dist;
          c.mu = Math.sqrt(b.friction * ob.friction); c.e = Math.min(b.restitution, ob.restitution);
          if (ob.fixed || ob.grabbed) c.b = null;
          b.inContact = true;
        }
      }
    }
  }

  _sphereStatic(b, cx, cy, cz, r, kind, o) {
    if (kind === 0) {
      this._sphereObb(b, cx, cy, cz, r, o, false);
    } else if (kind === 1) {
      // capsule
      const abx = o.bx - o.ax, aby = o.by - o.ay, abz = o.bz - o.az;
      const l2 = abx * abx + aby * aby + abz * abz;
      let t = l2 > 0 ? ((cx - o.ax) * abx + (cy - o.ay) * aby + (cz - o.az) * abz) / l2 : 0;
      t = clamp(t, 0, 1);
      const qx = o.ax + abx * t, qy = o.ay + aby * t, qz = o.az + abz * t;
      const dx = cx - qx, dy = cy - qy, dz = cz - qz;
      const rr = r + o.r;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-10) return;
      const dist = Math.sqrt(d2);
      const c = this._newContact();
      c.a = b; c.nx = dx / dist; c.ny = dy / dist; c.nz = dz / dist;
      c.px = cx - c.nx * r; c.py = cy - c.ny * r; c.pz = cz - c.nz * r; c.depth = rr - dist; c.mu = 0.5; c.e = 0.2;
      b.inContact = true;
    } else {
      if (!o.active) return;
      const dx = cx - o.x, dy = cy - o.y, dz = cz - o.z;
      const rr = r + o.r;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-10) return;
      const dist = Math.sqrt(d2);
      const c = this._newContact();
      c.a = b; c.nx = dx / dist; c.ny = dy / dist; c.nz = dz / dist;
      c.px = cx - c.nx * r; c.py = cy - c.ny * r; c.pz = cz - c.nz * r; c.depth = rr - dist; c.mu = 0.6; c.e = 0.1;
      b.inContact = true;
    }
  }

  /** sphere vs oriented box. Static boxes have ax/ay/az vectors; kinematic have `a` (9) + previous pose for velocity. */
  _sphereObb(b, cx, cy, cz, r, o, kinematic) {
    let c0, c1, c2, ax, ay, az, hx, hy, hz;
    if (kinematic) {
      c0 = o.c[0]; c1 = o.c[1]; c2 = o.c[2];
      const a = o.a; ax = [a[0], a[1], a[2]]; ay = [a[3], a[4], a[5]]; az = [a[6], a[7], a[8]];
      hx = o.h[0]; hy = o.h[1]; hz = o.h[2];
    } else {
      c0 = o.cx; c1 = o.cy; c2 = o.cz; ax = o.ax; ay = o.ay; az = o.az; hx = o.hx; hy = o.hy; hz = o.hz;
    }
    const dx = cx - c0, dy = cy - c1, dz = cz - c2;
    const lx = dx * ax[0] + dy * ax[1] + dz * ax[2];
    const ly = dx * ay[0] + dy * ay[1] + dz * ay[2];
    const lz = dx * az[0] + dy * az[1] + dz * az[2];
    const qx = clamp(lx, -hx, hx), qy = clamp(ly, -hy, hy), qz = clamp(lz, -hz, hz);
    let nxl = lx - qx, nyl = ly - qy, nzl = lz - qz;
    let d2 = nxl * nxl + nyl * nyl + nzl * nzl;
    let depth, nlx, nly, nlz;
    if (d2 > 1e-10) {
      if (d2 >= r * r) return;
      const d = Math.sqrt(d2);
      depth = r - d; nlx = nxl / d; nly = nyl / d; nlz = nzl / d;
    } else {
      // inside: push out along the shallowest axis
      const px = hx - Math.abs(lx), py = hy - Math.abs(ly), pz = hz - Math.abs(lz);
      if (px <= py && px <= pz) { nlx = Math.sign(lx) || 1; nly = 0; nlz = 0; depth = px + r; }
      else if (py <= pz) { nlx = 0; nly = Math.sign(ly) || 1; nlz = 0; depth = py + r; }
      else { nlx = 0; nly = 0; nlz = Math.sign(lz) || 1; depth = pz + r; }
    }
    const c = this._newContact();
    c.a = b;
    c.nx = nlx * ax[0] + nly * ay[0] + nlz * az[0];
    c.ny = nlx * ax[1] + nly * ay[1] + nlz * az[1];
    c.nz = nlx * ax[2] + nly * ay[2] + nlz * az[2];
    c.px = cx - c.nx * r; c.py = cy - c.ny * r; c.pz = cz - c.nz * r;
    c.depth = depth; c.mu = kinematic ? 1.1 : 0.6; c.e = 0.15;
    if (kinematic) {
      // velocity of the box surface at the contact point
      const qxw = qx, qyw = qy, qzw = qz;
      const pa = o.pa, pc = o.pc;
      const nowx = c0 + ax[0] * qxw + ay[0] * qyw + az[0] * qzw;
      const nowy = c1 + ax[1] * qxw + ay[1] * qyw + az[1] * qzw;
      const nowz = c2 + ax[2] * qxw + ay[2] * qyw + az[2] * qzw;
      const prx = pc[0] + pa[0] * qxw + pa[3] * qyw + pa[6] * qzw;
      const pry = pc[1] + pa[1] * qxw + pa[4] * qyw + pa[7] * qzw;
      const prz = pc[2] + pa[2] * qxw + pa[5] * qyw + pa[8] * qzw;
      const idt = 1 / this.kinDt;
      c.kx = clamp((nowx - prx) * idt, -12, 12); c.ky = clamp((nowy - pry) * idt, -12, 12); c.kz = clamp((nowz - prz) * idt, -12, 12);
      c.e = 0.05;
      if (b.asleep) b.wake();
    }
    b.inContact = true;
  }

  _solve(dt) {
    const nc = this.nc, cs = this.contacts;
    const beta = 0.18, slop = 0.004;
    // prepare
    for (let i = 0; i < nc; i++) {
      const c = cs[i];
      const a = c.a, b = c.b;
      c.rax = c.px - a.p[0]; c.ray = c.py - a.p[1]; c.raz = c.pz - a.p[2];
      if (b) { c.rbx = c.px - b.p[0]; c.rby = c.py - b.p[1]; c.rbz = c.pz - b.p[2]; }
      // tangents
      let tx, ty, tz;
      if (Math.abs(c.nx) < 0.7) { tx = 0; ty = -c.nz; tz = c.ny; } else { tx = c.nz; ty = 0; tz = -c.nx; }
      let l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
      c.t1x = tx; c.t1y = ty; c.t1z = tz;
      c.t2x = c.ny * tz - c.nz * ty; c.t2y = c.nz * tx - c.nx * tz; c.t2z = c.nx * ty - c.ny * tx;
      c.K = this._eff(c, c.nx, c.ny, c.nz);
      c.Kt1 = this._eff(c, c.t1x, c.t1y, c.t1z);
      c.Kt2 = this._eff(c, c.t2x, c.t2y, c.t2z);
      // restitution target from pre-solve velocity
      const vn = this._relVn(c);
      c.bounce = vn < -1.2 ? -c.e * vn : 0;
      c.bias = Math.min(3.5, (beta / dt) * Math.max(0, c.depth - slop));
    }
    for (let it = 0; it < this.iter; it++) {
      for (let i = 0; i < nc; i++) {
        const c = cs[i];
        // normal
        const vn = this._relVn(c);
        let dj = (-vn + c.bounce + c.bias) / c.K;
        const old = c.jn;
        c.jn = Math.max(0, old + dj);
        dj = c.jn - old;
        if (dj !== 0) this._apply(c, c.nx * dj, c.ny * dj, c.nz * dj);
        // friction
        const maxF = c.mu * c.jn;
        const v1 = this._relV(c, c.t1x, c.t1y, c.t1z);
        let d1 = -v1 / c.Kt1;
        const o1 = c.j1; c.j1 = clamp(o1 + d1, -maxF, maxF); d1 = c.j1 - o1;
        if (d1 !== 0) this._apply(c, c.t1x * d1, c.t1y * d1, c.t1z * d1);
        const v2 = this._relV(c, c.t2x, c.t2y, c.t2z);
        let d2 = -v2 / c.Kt2;
        const o2 = c.j2; c.j2 = clamp(o2 + d2, -maxF, maxF); d2 = c.j2 - o2;
        if (d2 !== 0) this._apply(c, c.t2x * d2, c.t2y * d2, c.t2z * d2);
      }
    }
    // impact callbacks + rolling resistance (constant torque so bodies rest on gentle slopes)
    this._rollStamp = (this._rollStamp || 0) + 1;
    for (let i = 0; i < nc; i++) {
      const c = cs[i];
      const a = c.a;
      if ((c.terrain || c.jn > 0) && a._roll !== this._rollStamp) {
        a._roll = this._rollStamp;
        const wm = Math.hypot(a.w[0], a.w[1], a.w[2]);
        if (wm > 0) {
          const dec = (a.rollK * this.gravity / Math.max(0.08, c.rad)) * dt + a.rollDamp * wm * dt;
          const k = Math.max(0, wm - dec) / wm;
          a.w[0] *= k; a.w[1] *= k; a.w[2] *= k;
        }
      }
      if (c.bounce > 0 && this.onBodyHit) this.onBodyHit(c.a, c.bounce + 1.2, c);
    }
  }
  _eff(c, dx, dy, dz) {
    const a = c.a;
    let k = a.invMass + this._angTerm(a, c.rax, c.ray, c.raz, dx, dy, dz);
    if (c.b) k += c.b.invMass + this._angTerm(c.b, c.rbx, c.rby, c.rbz, dx, dy, dz);
    return k;
  }
  _angTerm(b, rx, ry, rz, dx, dy, dz) {
    // (r x d), rotate to local, scale, rotate back, dot with (r x d)
    const cx = ry * dz - rz * dy, cy = rz * dx - rx * dz, cz = rx * dy - ry * dx;
    const R = b.R;
    const lx = R[0] * cx + R[3] * cy + R[6] * cz, ly = R[1] * cx + R[4] * cy + R[7] * cz, lz = R[2] * cx + R[5] * cy + R[8] * cz;
    const sx = lx * b.iix, sy = ly * b.iiy, sz = lz * b.iiz;
    const wx = R[0] * sx + R[1] * sy + R[2] * sz, wy = R[3] * sx + R[4] * sy + R[5] * sz, wz = R[6] * sx + R[7] * sy + R[8] * sz;
    return (wx * cx + wy * cy + wz * cz) * 1;
  }
  _relVn(c) { return this._relV(c, c.nx, c.ny, c.nz); }
  _relV(c, dx, dy, dz) {
    const a = c.a;
    let vx = a.v[0] + a.w[1] * c.raz - a.w[2] * c.ray, vy = a.v[1] + a.w[2] * c.rax - a.w[0] * c.raz, vz = a.v[2] + a.w[0] * c.ray - a.w[1] * c.rax;
    if (c.b) {
      const b = c.b;
      vx -= b.v[0] + b.w[1] * c.rbz - b.w[2] * c.rby; vy -= b.v[1] + b.w[2] * c.rbx - b.w[0] * c.rbz; vz -= b.v[2] + b.w[0] * c.rby - b.w[1] * c.rbx;
    } else { vx -= c.kx; vy -= c.ky; vz -= c.kz; }
    return vx * dx + vy * dy + vz * dz;
  }
  _apply(c, jx, jy, jz) {
    const a = c.a;
    a.v[0] += jx * a.invMass; a.v[1] += jy * a.invMass; a.v[2] += jz * a.invMass;
    this._applyAng(a, c.rax, c.ray, c.raz, jx, jy, jz, 1);
    if (c.b) {
      const b = c.b;
      b.v[0] -= jx * b.invMass; b.v[1] -= jy * b.invMass; b.v[2] -= jz * b.invMass;
      this._applyAng(b, c.rbx, c.rby, c.rbz, jx, jy, jz, -1);
    }
  }
  _applyAng(b, rx, ry, rz, jx, jy, jz, s) {
    const cx = ry * jz - rz * jy, cy = rz * jx - rx * jz, cz = rx * jy - ry * jx;
    const R = b.R;
    const lx = R[0] * cx + R[3] * cy + R[6] * cz, ly = R[1] * cx + R[4] * cy + R[7] * cz, lz = R[2] * cx + R[5] * cy + R[8] * cz;
    const sx = lx * b.iix, sy = ly * b.iiy, sz = lz * b.iiz;
    b.w[0] += s * (R[0] * sx + R[1] * sy + R[2] * sz);
    b.w[1] += s * (R[3] * sx + R[4] * sy + R[5] * sz);
    b.w[2] += s * (R[6] * sx + R[7] * sy + R[8] * sz);
  }

  /** Does a sphere (x,y,z,r) touch any static collider? Returns the collider's tag (or true). */
  pointStatic(x, y, z, r) {
    let hit = null;
    this.queryStatics(x - r, z - r, x + r, z + r, (kind, o) => {
      if (hit) return;
      if (kind === 0) {
        const dx = x - o.cx, dy = y - o.cy, dz = z - o.cz;
        const lx = dx * o.ax[0] + dy * o.ax[1] + dz * o.ax[2], ly = dx * o.ay[0] + dy * o.ay[1] + dz * o.ay[2], lz = dx * o.az[0] + dy * o.az[1] + dz * o.az[2];
        const qx = clamp(lx, -o.hx, o.hx), qy = clamp(ly, -o.hy, o.hy), qz = clamp(lz, -o.hz, o.hz);
        const d2 = (lx - qx) ** 2 + (ly - qy) ** 2 + (lz - qz) ** 2;
        if (d2 < r * r) hit = o.tag || true;
      } else if (kind === 1) {
        const abx = o.bx - o.ax, aby = o.by - o.ay, abz = o.bz - o.az;
        const l2 = abx * abx + aby * aby + abz * abz;
        const t = l2 > 0 ? clamp(((x - o.ax) * abx + (y - o.ay) * aby + (z - o.az) * abz) / l2, 0, 1) : 0;
        const d2 = (x - o.ax - abx * t) ** 2 + (y - o.ay - aby * t) ** 2 + (z - o.az - abz * t) ** 2;
        if (d2 < (r + o.r) ** 2) hit = o.tag || true;
      } else if (o.active) {
        const d2 = (x - o.x) ** 2 + (y - o.y) ** 2 + (z - o.z) ** 2;
        if (d2 < (r + o.r) ** 2) hit = o.tag || true;
      }
    });
    return hit;
  }
  /** Does a rotated 2D footprint (centre cx,cz, half extents hx,hz, yaw) overlap a static collider within y range [y0,y1]? */
  footprintStatic(cx, cz, hx, hz, yaw, y0, y1) {
    const R = Math.hypot(hx, hz);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let hit = null;
    // footprint axes: u=(c,-s), v=(s,c)
    this.queryStatics(cx - R, cz - R, cx + R, cz + R, (kind, o) => {
      if (hit) return;
      if (kind === 0) {
        if (o.cy + o.hy < y0 || o.cy - o.hy > y1) return;
        // SAT between two 2D OBBs
        const A = [[c, -s], [s, c]], B = [[o.ax[0], o.ax[2]], [o.az[0], o.az[2]]];
        const dx = o.cx - cx, dz = o.cz - cz;
        for (const ax of [A[0], A[1], B[0], B[1]]) {
          const ra = hx * Math.abs(c * ax[0] - s * ax[1]) + hz * Math.abs(s * ax[0] + c * ax[1]);
          const rb = o.hx * Math.abs(B[0][0] * ax[0] + B[0][1] * ax[1]) + o.hz * Math.abs(B[1][0] * ax[0] + B[1][1] * ax[1]);
          if (Math.abs(dx * ax[0] + dz * ax[1]) > ra + rb) return;
        }
        hit = o.tag || true;
      } else if (kind === 1) {
        if (Math.max(o.ay, o.by) + o.r < y0 || Math.min(o.ay, o.by) - o.r > y1) return;
        // approximate: distance from capsule axis (2D) to the footprint rectangle
        const n = 4;
        for (let k = 0; k <= n; k++) {
          const px = o.ax + ((o.bx - o.ax) * k) / n, pz = o.az + ((o.bz - o.az) * k) / n;
          const dx = px - cx, dz = pz - cz;
          const lx = dx * c - dz * s, lz = dx * s + dz * c;
          const qx = clamp(lx, -hx, hx), qz = clamp(lz, -hz, hz);
          if ((lx - qx) ** 2 + (lz - qz) ** 2 < o.r * o.r) { hit = o.tag || true; return; }
        }
      } else if (o.active) {
        if (o.y + o.r < y0 || o.y - o.r > y1) return;
        const dx = o.x - cx, dz = o.z - cz;
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        const qx = clamp(lx, -hx, hx), qz = clamp(lz, -hz, hz);
        if ((lx - qx) ** 2 + (lz - qz) ** 2 < o.r * o.r) hit = o.tag || true;
      }
    });
    return hit;
  }

  /** Bodies whose bounding sphere is within r of (x,y,z). */
  queryBodies(x, y, z, r, out = []) {
    for (const b of this.bodies) {
      if (!b.alive) continue;
      const dx = b.p[0] - x, dy = b.p[1] - y, dz = b.p[2] - z;
      const rr = r + b.radius;
      if (dx * dx + dy * dy + dz * dz < rr * rr) out.push(b);
    }
    return out;
  }
  /** Free embedded bodies whose supporting terrain has been removed. */
  releaseCheck() {
    const hf = this.hf;
    for (const b of this.bodies) {
      if (!b.fixed) continue;
      const ground = hf.heightAt(b.p[0], b.p[2]);
      const r = b.user.r || b.radius;
      if (ground < b.p[1] - r * (b.user.embed ?? 0.45) - 0.12) {
        b.fixed = false; b.wake(); b.moved = true;
        b.v[1] = -0.1;
        if (b.user.sph) b.user.sph.active = false;
      }
    }
  }
}
