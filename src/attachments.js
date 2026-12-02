// Attachments: each has a THREE.Group mounted on the bucket frame (origin = bucket pin, tool axis = -Y, mouth/back = +Z).
import * as THREE from 'three';
import { Builder } from './gfx.js';
import { G } from './machine-geom.js';
import { clamp, damp, approach, DEG, wrapAngle } from './util.js';
import { quatToMat } from './physics.js';

const STEEL = 0x3a3f45, EDGE = 0x9aa0a8, DARK = 0x1c1e21, LIGHT = 0x6c737b, YEL = 0xf2b705;
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

export function polyArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return Math.abs(a) / 2;
}

/** Strip geometry along a polyline of (u,v) points extruded across x in [-w/2, w/2]; u forward => z = -u. */
export function stripGeometry(poly, width) {
  const pos = [], idx = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) pos.push(-width / 2, poly[i][1], -poly[i][0], width / 2, poly[i][1], -poly[i][0]);
  for (let i = 0; i < n - 1; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const GP_PROFILE = [[0, -1.25], [0.28, -1.17], [0.50, -0.98], [0.60, -0.72], [0.58, -0.45], [0.42, -0.2], [0.2, -0.03], [-0.05, 0.04], [-0.42, -0.22]];
const DITCH_PROFILE = [[0, -0.74], [0.2, -0.7], [0.36, -0.57], [0.42, -0.37], [0.36, -0.17], [0.16, -0.03], [-0.08, 0.02], [-0.34, -0.18]];
const scaleProfile = (p, su, sv) => p.map(([u, v]) => [u * su, v * sv]);

/** Collider boxes (tool-local) that follow a bucket profile (belly panels + side plates). */
export function profileColliders(group, profile, W) {
  const defs = [];
  for (let i = 0; i < profile.length; i++) {
    const a = profile[i], b = profile[(i + 1) % profile.length];
    const du = b[0] - a[0], dv = b[1] - a[1];
    const L = Math.hypot(du, dv);
    if (L < 0.05) continue;
    defs.push([group, 0, (a[1] + b[1]) / 2, -(a[0] + b[0]) / 2, W / 2, 0.035, L / 2, Math.atan2(-dv, -du)]);
  }
  let umin = 1e9, umax = -1e9, vmin = 1e9, vmax = -1e9;
  for (const [u, v] of profile) { umin = Math.min(umin, u); umax = Math.max(umax, u); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v); }
  for (const sx of [-1, 1]) defs.push([group, sx * (W / 2 - 0.02), (vmin + vmax) / 2, -(umin + umax) / 2, 0.025, (vmax - vmin) / 2, (umax - umin) / 2, 0]);
  return defs;
}
function profilePoints(profile, W) {
  const pts = [];
  for (const [u, v] of profile) for (const sx of [-1, 0, 1]) pts.push([sx * (W / 2 - 0.05), v, -u, 0.12]);
  return pts;
}

export class Attachment {
  constructor(def) {
    this.def = def;
    this.id = def.id; this.name = def.name; this.kind = def.kind || 'bucket';
    this.group = new THREE.Group();
    this.digFrame = null;
    this.machine = null;
    this.state = {};
    this.colliderDefs = [];
    this.collisionPoints = null;
    this.dig = null;
    this.hints = { activate: null, aux1: null, aux2: null };
    this.trackY = -1.0;
    this.mass = 0.1;
  }
  attach(machine) {}
  detach() { this.release && this.release(true); }
  update(dt, c, machine, ctx) {}
  tipWorld(out) {
    const f = this.digFrame || this.group;
    f.updateWorldMatrix(true, false);
    const d = this.dig;
    if (d && d.tip) out.set(d.tip[0], d.tip[1], d.tip[2]);
    else if (d && d.bottom != null) out.set(0, d.bottom, 0);
    else out.set(0, this.trackY, 0);
    return out.applyMatrix4(f.matrixWorld);
  }
}

// ------------------------------------------------------------------ buckets
export function buildBucket(opts = {}) {
  const W = opts.width ?? 1.15;
  const col = opts.color ?? STEEL;
  const teeth = opts.teeth ?? 5;
  const prof = opts.profile ?? GP_PROFILE;
  const b = new Builder();
  if (opts.skeleton) {
    // bars following the profile, plus rim and back
    const nb = Math.max(4, Math.round(W / 0.11));
    for (let k = 0; k < nb; k++) {
      const x = -W / 2 + 0.04 + (k * (W - 0.08)) / (nb - 1);
      for (let i = 0; i < prof.length - 1; i++) {
        const a = new THREE.Vector3(x, prof[i][1], -prof[i][0]), c2 = new THREE.Vector3(x, prof[i + 1][1], -prof[i + 1][0]);
        b.rod(a, c2, 0.026, col, 5);
      }
    }
    for (let i = 0; i < prof.length - 1; i++) b.rod(new THREE.Vector3(-W / 2 + 0.02, prof[i][1], -prof[i][0]), new THREE.Vector3(W / 2 - 0.02, prof[i][1], -prof[i][0]), 0.022, col, 5);
  } else {
    b.geo(stripGeometry(prof, W - 0.04), col, null, 'double');
    const inner = prof.map((p, i) => {
      const prev = prof[Math.max(0, i - 1)], next = prof[Math.min(prof.length - 1, i + 1)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1];
      const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      return [p[0] - ty * 0.035, p[1] + tx * 0.035];
    });
    b.geo(stripGeometry(inner, W - 0.1), opts.liner ?? 0x6e757d, null, 'double');
  }
  if (opts.skeleton) {
    for (const sx of [-1, 1]) for (let i = 0; i < prof.length; i++) {
      const a = prof[i], c2 = prof[(i + 1) % prof.length];
      b.rod(new THREE.Vector3(sx * (W / 2 - 0.02), a[1], -a[0]), new THREE.Vector3(sx * (W / 2 - 0.02), c2[1], -c2[0]), 0.03, col, 5);
    }
  } else for (const sx of [-1, 1]) b.beam(prof.concat([[prof[prof.length - 1][0], prof[prof.length - 1][1]]]), 0.04, col, sx * (W / 2 - 0.02), 0, 0);
  const T = prof[0], B1 = prof[1];
  const dx = T[0] - B1[0], dy = T[1] - B1[1];
  const dl = Math.hypot(dx, dy);
  const ux = dx / dl, uy = dy / dl;
  b.box(W, 0.06, 0.2, EDGE, 0, T[1] + 0.02, -(T[0] + ux * 0.04));
  for (const sx of [-1, 1]) b.box(0.07, 0.14, 0.3, EDGE, sx * (W / 2 - 0.03), T[1] + 0.06, -(T[0] + ux * 0.04));
  if (teeth > 0) {
    for (let i = 0; i < teeth; i++) {
      const x = teeth === 1 ? 0 : -W / 2 + 0.16 + (i * (W - 0.32)) / (teeth - 1);
      const len = opts.toothLen ?? 0.24;
      const cu = T[0] + ux * len * 0.45, cv = T[1] + uy * len * 0.45 - 0.01;
      const g = new THREE.CylinderGeometry(0.012, opts.toothW ?? 0.055, len, 4, 1);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, uy, -ux).normalize());
      b.geo(g, 0xb9bfc6, new THREE.Matrix4().compose(new THREE.Vector3(x, cv, -cu), q, new THREE.Vector3(1, 1, 1)));
    }
  }
  for (const sx of [-1, 1]) {
    b.box(0.08, 0.34, 0.34, col, sx * 0.2, -0.12, -0.04);
    b.box(0.08, 0.22, 0.3, col, sx * 0.3, 0.0, -G.Kb[0] + 0.04);
    b.cyl(0.05, 0.05, 0.12, LIGHT, 8, sx * 0.3, G.Kb[1], -G.Kb[0], 'x');
  }
  b.cyl(0.085, 0.085, 0.5, DARK, 10, 0, 0, 0, 'x');
  if (!opts.skeleton) for (const sx of [-0.3, 0, 0.3]) b.beam([[0.45, -0.95], [0.64, -0.7], [0.62, -0.42], [0.45, -0.18], [0.3, -0.5]], 0.04, col, sx * (W / 1.15));
  return { group: b.build(), profile: prof, width: W, area: polyArea(prof) };
}

/** Grabbing support shared by grapple / thumb / magnet / TRT-gripper. */
class Grabber {
  constructor(att) { this.att = att; this.held = null; this.rel = new THREE.Matrix4(); this.last = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.warn = 0; }
  tryGrab(frame, zone, machine, world, filter) {
    if (this.held || !world) return null;
    frame.updateWorldMatrix(true, false);
    _p.set(zone[0], zone[1], zone[2]).applyMatrix4(frame.matrixWorld);
    const S = machine.S;
    const rad = zone[3] * S;
    let best = null, bd = 1e9;
    for (const b of world.physics.bodies) {
      if (!b.alive || b.grabbed || !b.user.grab || b.fixed) continue;
      if (filter && !filter(b)) continue;
      const d = Math.hypot(b.p[0] - _p.x, b.p[1] - _p.y, b.p[2] - _p.z) - b.radius * 0.3;
      if (d < rad && d < bd) { bd = d; best = b; }
    }
    if (!best) return null;
    if (best.mass > machine.cls.mass * 170) {
      if (this.warn <= 0) { world.toast('Too heavy for this machine!', 'warn'); this.warn = 2; }
      return null;
    }
    this.held = best;
    best.grabbed = true; best.asleep = false; best.fixed = false;
    _m.compose(_p.set(best.p[0], best.p[1], best.p[2]), _q.set(best.q[0], best.q[1], best.q[2], best.q[3]), _s.set(1, 1, 1));
    this.rel.copy(frame.matrixWorld).invert().multiply(_m);
    this.last.set(best.p[0], best.p[1], best.p[2]);
    world.events.push({ type: 'grab', x: best.p[0], y: best.p[1], z: best.p[2] });
    return best;
  }
  hold(frame, dt, world) {
    const b = this.held;
    if (!b) return;
    if (!b.alive) { this.held = null; return; }
    frame.updateWorldMatrix(true, false);
    _m.multiplyMatrices(frame.matrixWorld, this.rel);
    _m.decompose(_p, _q, _s);
    this.vel.set((_p.x - this.last.x) / Math.max(dt, 1e-3), (_p.y - this.last.y) / Math.max(dt, 1e-3), (_p.z - this.last.z) / Math.max(dt, 1e-3));
    this.last.copy(_p);
    b.p[0] = _p.x; b.p[1] = _p.y; b.p[2] = _p.z;
    b.q[0] = _q.x; b.q[1] = _q.y; b.q[2] = _q.z; b.q[3] = _q.w;
    quatToMat(b.q, b.R);
    b.v[0] = b.v[1] = b.v[2] = 0; b.w[0] = b.w[1] = b.w[2] = 0;
    b.moved = true; b.asleep = false; b.sleepT = 0;
    if (world) world.physics._updateWC(b);
  }
  release(world) {
    const b = this.held;
    if (!b) return;
    b.grabbed = false; b.asleep = false; b.sleepT = 0;
    b.v[0] = clamp(this.vel.x, -6, 6); b.v[1] = clamp(this.vel.y, -6, 6); b.v[2] = clamp(this.vel.z, -6, 6);
    this.held = null;
    if (world) world.events.push({ type: 'release', x: b.p[0], y: b.p[1], z: b.p[2] });
  }
}

export class BucketAttachment extends Attachment {
  constructor(def) {
    super(def);
    const o = buildBucket(def.bucket || {});
    this.group.add(o.group);
    this.profile = o.profile; this.width = o.width;
    const cap = def.capacity ?? o.area * o.width * 0.95;
    this.dig = { type: 'bucket', profile: o.profile, width: o.width, capacity: cap, scoop: 1, cutPower: def.cutPower ?? 1, sieve: def.sieve, pours: true };
    this.colliderDefs = profileColliders(this.group, o.profile, o.width);
    this.collisionPoints = profilePoints(o.profile, o.width);
    this.trackY = o.profile[0][1];
    this._makeHeap(o.profile, o.width);
    this.hints = { activate: null, aux1: def.thumb ? ['Thumb close', 'Thumb open'] : null, aux2: null };
    if (def.thumb) this._makeThumb();
  }
  _makeHeap(prof, W) {
    const T = prof[0], R = prof[prof.length - 1];
    const cu = T[0] - R[0], cv = T[1] - R[1];
    const cl = Math.hypot(cu, cv);
    const cuN = cu / cl, cvN = cv / cl;
    const nu = cvN, nv = -cuN;
    const chord = new THREE.Vector3(0, cvN, -cuN), norm = new THREE.Vector3(0, nv, -nu), lat = new THREE.Vector3(1, 0, 0);
    const mid = new THREE.Vector3(0, (T[1] + R[1]) / 2, -(T[0] + R[0]) / 2);
    this.heapBase = { cl, W };
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), new THREE.MeshLambertMaterial({ color: 0x6b4f35, flatShading: true }));
    mesh.castShadow = true;
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(lat, norm, chord));
    mesh.position.copy(mid).addScaledVector(norm, -0.1);
    mesh.visible = false;
    this.heap = mesh;
    (this.digFrame || this.group).add(mesh);
  }
  setFill(frac, r, g, b) {
    const h = this.heap;
    if (!h) return;
    if (frac < 0.02) { h.visible = false; return; }
    h.visible = true;
    const { cl, W } = this.heapBase;
    const f = Math.min(frac, 1.25);
    h.scale.set((W / 2 - 0.05) * Math.min(1, 0.5 + f), 0.08 + 0.34 * f, cl * 0.5 * Math.min(1, 0.45 + f * 0.6));
    h.material.color.setRGB(r * 0.95, g * 0.95, b * 0.95);
  }
  _makeThumb() {
    const t = new THREE.Group();
    const b = new Builder();
    b.plate([[0, 0.12], [0.12, 0.12], [0.1, -0.7], [-0.05, -1.12], [-0.4, -1.14], [-0.4, -1.02], [-0.1, -1.0], [-0.1, -0.7]].map(([z, y]) => [z, y]), 0.1, STEEL, 0, 0, 0, 0, Math.PI / 2, 0);
    b.cyl(0.06, 0.06, 0.3, DARK, 8, 0, 0, 0, 'x');
    t.add(b.build());
    t.position.set(0, 0.1, 0.5);
    this.group.add(t);
    this.thumb = t; this.thumbOpen = 1;
    this.grabber = new Grabber(this);
  }
  update(dt, c, machine, ctx) {
    if (this.thumb) {
      this.thumbOpen = clamp(this.thumbOpen + c.aux1 * dt * 0.9, 0, 1);
      const held = this.grabber.held;
      const minOpen = held ? 0.35 : 0;
      this.thumbOpen = Math.max(this.thumbOpen, minOpen);
      this.thumb.rotation.x = (1 - this.thumbOpen) * 1.15 - 0.1;
      const world = ctx && ctx.world;
      if (this.thumbOpen < 0.45 && !held) this.grabber.tryGrab(this.group, [0, -0.95, 0.15, 0.6], machine, world, null);
      if (held && this.thumbOpen > 0.7) this.grabber.release(world);
      this.grabber.hold(this.group, dt, world);
      this.grabber.warn -= dt;
    }
  }
  release(force) { if (this.grabber) this.grabber.release(this.machine && this.machine.world); }
}

// ---------------------------------------------------------------- tiltrotator
export class TiltRotator extends Attachment {
  constructor(def) {
    super(def);
    // tilt group (about Z) -> rotator (about Y) -> bucket
    this.tilt = new THREE.Group();
    this.rot = new THREE.Group();
    const top = new Builder();
    top.cyl(0.2, 0.22, 0.2, DARK, 12, 0, -0.1, 0);
    top.box(0.55, 0.14, 0.5, YEL, 0, -0.22, 0);
    this.group.add(top.build());
    this.group.add(this.tilt);
    this.tilt.position.set(0, -0.28, 0);
    const tb = new Builder();
    tb.box(0.62, 0.3, 0.46, DARK, 0, -0.08, 0);
    tb.cyl(0.07, 0.07, 0.5, EDGE, 8, 0.28, -0.05, 0.0, 'z'); tb.cyl(0.07, 0.07, 0.5, EDGE, 8, -0.28, -0.05, 0.0, 'z');
    tb.cyl(0.26, 0.26, 0.14, STEEL, 14, 0, -0.28, 0);
    this.tilt.add(tb.build());
    this.tilt.add(this.rot);
    this.rot.position.set(0, -0.36, 0);
    const o = buildBucket({ width: 1.3, profile: scaleProfile(DITCH_PROFILE, 0.9, 0.95), teeth: 0, color: 0x424850 });
    this.bucketGroup = o.group;
    this.rot.add(o.group);
    this.digFrame = this.rot;
    this.profile = o.profile; this.width = o.width;
    this.dig = { type: 'bucket', profile: o.profile, width: o.width, capacity: o.area * o.width * 0.9, cutPower: 0.9, pours: true };
    this.colliderDefs = profileColliders(this.rot, o.profile, o.width);
    this.collisionPoints = profilePoints(o.profile, o.width).map((p) => [p[0], p[1] - 0.65, p[2], p[3]]);
    this.trackY = -1.15;
    this.tiltA = 0; this.rotA = 0;
    this.hints = { activate: null, aux1: ['Tilt left', 'Tilt right'], aux2: ['Rotate ↺', 'Rotate ↻'] };
    this.heapBase = null;
    this._makeHeap(o.profile, o.width);
  }
  _makeHeap(prof, W) { BucketAttachment.prototype._makeHeap.call(this, prof, W); }
  setFill(frac, r, g, b) { BucketAttachment.prototype.setFill.call(this, frac, r, g, b); }
  update(dt, c) {
    this.tiltA = clamp(this.tiltA - c.aux1 * dt * 0.95, -0.8, 0.8);
    this.rotA = wrapAngle(this.rotA + c.aux2 * dt * 1.5);
    this.tilt.rotation.z = this.tiltA;
    this.rot.rotation.y = this.rotA;
  }
}

// -------------------------------------------------------------------- breaker
export class Breaker extends Attachment {
  constructor(def) {
    super(def);
    const b = new Builder();
    b.box(0.5, 0.3, 0.5, DARK, 0, -0.2, 0);
    b.box(0.46, 1.05, 0.46, YEL, 0, -0.9, 0);
    b.box(0.5, 0.12, 0.5, DARK, 0, -1.43, 0); b.box(0.5, 0.12, 0.5, DARK, 0, -0.45, 0);
    for (const sx of [-1, 1]) { b.box(0.06, 0.8, 0.3, STEEL, sx * 0.25, -0.9, 0); b.cyl(0.03, 0.03, 0.5, EDGE, 6, sx * 0.28, -0.9, 0.0, 'z'); }
    b.box(0.34, 0.5, 0.05, 0x111, 0, -0.9, 0.24);
    b.box(0.4, 0.14, 0.01, 0xffffff, 0, -0.9, 0.2555);
    b.cyl(0.085, 0.085, 0.5, DARK, 10, 0, 0, 0, 'x');
    this.group.add(b.build());
    this.chisel = new THREE.Group();
    const cb = new Builder();
    cb.cyl(0.075, 0.075, 0.85, 0x6a7078, 10, 0, -0.42, 0);
    cb.cyl(0.075, 0.02, 0.35, 0x8a9096, 8, 0, -1.02, 0);
    this.chisel.add(cb.build());
    this.chisel.position.set(0, -1.5, 0);
    this.group.add(this.chisel);
    this.dig = { type: 'hammer', tip: [0, -2.18, 0], rate: 8 };
    this.collisionPoints = [[0, -2.1, 0, 0.14], [0, -1.4, 0, 0.25], [0, -0.8, 0, 0.28]];
    this.colliderDefs = [[this.group, 0, -0.9, 0, 0.25, 0.55, 0.25], [this.group, 0, -1.9, 0, 0.07, 0.35, 0.07]];
    this.trackY = -2.0;
    this.hints = { activate: 'Hammer', aux1: null, aux2: null };
    this.recoil = 0;
  }
  update(dt, c, machine) {
    const active = this.state.active;
    this.t = (this.t || 0) + dt;
    if (active) {
      const f = 8 * Math.PI * 2;
      const ext = this.state.touching ? (this.state.extend || 0) : 0;
      this.chisel.position.y = -1.5 - ext + (Math.sin(this.t * f) * 0.5 - 0.5) * 0.06 * (this.state.touching ? 0.4 : 1);
      this.group.position.x = (Math.random() - 0.5) * 0.006; this.group.position.z = (Math.random() - 0.5) * 0.006;
    } else { this.chisel.position.y = -1.5; this.group.position.x = 0; this.group.position.z = 0; }
  }
}

// ------------------------------------------------------------------- grapple
export class Grapple extends Attachment {
  constructor(def) {
    super(def);
    this.rot = new THREE.Group();
    const top = new Builder();
    top.cyl(0.2, 0.22, 0.2, DARK, 12, 0, -0.1, 0);
    this.group.add(top.build());
    this.group.add(this.rot);
    this.rot.position.set(0, -0.2, 0);
    const b = new Builder();
    b.cyl(0.24, 0.24, 0.3, STEEL, 14, 0, -0.1, 0);
    b.box(0.85, 0.5, 0.7, YEL, 0, -0.45, 0);
    b.box(0.9, 0.08, 0.74, DARK, 0, -0.74, 0);
    for (const sx of [-1, 1]) b.cyl(0.08, 0.08, 0.76, EDGE, 8, sx * 0.34, -0.7, 0, 'z');
    this.rot.add(b.build());
    const jaw = (sx) => {
      const g = new THREE.Group();
      const jb = new Builder();
      const pts = [[-0.1, 0.12], [0.1, 0.12], [0.12, -0.5], [0.3, -1.0], [0.62, -1.28], [0.6, -1.42], [0.22, -1.2], [-0.12, -0.55]].map(([x, y]) => [x * sx, y]);
      if (sx < 0) pts.reverse();
      jb.plate(pts, 0.5, STEEL);
      jb.plate([[0.05 * sx, -0.6], [0.2 * sx, -1.0], [0.55 * sx, -1.2], [0.5 * sx, -1.1], [0.15 * sx, -0.9]].map((p) => p), 0.56, YEL, 0, 0, 0.0);
      for (const z of [-0.2, 0.2]) jb.box(0.1, 0.14, 0.12, EDGE, 0.56 * sx, -1.4, z);
      g.add(jb.build());
      g.position.set(-0.34 * -sx * -1, -0.72, 0);
      return g;
    };
    this.jawL = jaw(1); this.jawL.position.set(-0.32, -0.72, 0);
    this.jawR = jaw(-1); this.jawR.position.set(0.32, -0.72, 0);
    this.rot.add(this.jawL, this.jawR);
    this.open = 1; this.rotA = 0;
    this.grabber = new Grabber(this);
    this.dig = { type: 'grab' };
    this.digFrame = this.rot;
    this.collisionPoints = [[0, -0.6, 0, 0.3], [-0.5, -1.5, 0, 0.2], [0.5, -1.5, 0, 0.2], [0, -1.7, 0, 0.2]];
    this.colliderDefs = [[this.rot, 0, -0.45, 0, 0.45, 0.28, 0.36]];
    this.trackY = -1.5;
    this.hints = { activate: null, aux1: ['Close jaws', 'Open jaws'], aux2: ['Rotate ↺', 'Rotate ↻'] };
  }
  update(dt, c, machine, ctx) {
    const held = this.grabber.held;
    this.open = clamp(this.open + c.aux1 * dt * 0.8, held ? 0.28 : 0, 1);
    this.rotA = wrapAngle(this.rotA + c.aux2 * dt * 1.5);
    this.rot.rotation.y = this.rotA;
    const a = this.open * 0.95;
    this.jawL.rotation.z = -a; this.jawR.rotation.z = a;
    const world = ctx && ctx.world;
    if (!held && this.open < 0.5) this.grabber.tryGrab(this.rot, [0, -1.05, 0, 0.8], machine, world, null);
    if (held && this.open > 0.6) this.grabber.release(world);
    this.grabber.hold(this.rot, dt, world);
    this.grabber.warn -= dt;
  }
}

// ---------------------------------------------------------------------- auger
export class Auger extends Attachment {
  constructor(def) {
    super(def);
    const b = new Builder();
    b.box(0.5, 0.24, 0.5, DARK, 0, -0.18, 0);
    b.cyl(0.24, 0.26, 0.55, YEL, 14, 0, -0.55, 0);
    b.cyl(0.14, 0.14, 0.2, STEEL, 10, 0, -0.92, 0);
    b.cyl(0.085, 0.085, 0.5, DARK, 10, 0, 0, 0, 'x');
    this.group.add(b.build());
    this.screw = new THREE.Group();
    const sb = new Builder();
    sb.cyl(0.07, 0.07, 1.7, 0x555b62, 8, 0, -0.95, 0);
    const N = 44;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const a = t * Math.PI * 2 * 3.2;
      const r = 0.2 - t * 0.07;
      // flat flight segment tangent to the helix
      sb.box(r * 1.15, 0.035, 0.11, 0xc9a24a, Math.cos(a) * r * 0.58, -0.15 - t * 1.75, Math.sin(a) * r * 0.58, 0, -a, 0);
    }
    sb.cyl(0.0, 0.1, 0.32, 0x8a9096, 8, 0, -2.0 - 0.18, 0);
    this.screw.add(sb.build());
    this.screw.position.set(0, -1.0, 0);
    this.group.add(this.screw);
    this.dig = { type: 'auger', tip: [0, -2.5, 0], radius: 0.24 };
    this.collisionPoints = [[0, -2.3, 0, 0.2], [0, -1.4, 0, 0.25]];
    this.colliderDefs = [[this.group, 0, -0.55, 0, 0.28, 0.4, 0.28]];
    this.trackY = -2.2;
    this.hints = { activate: 'Drill', aux1: null, aux2: null };
    this.spin = 0;
  }
  update(dt) {
    const on = this.state.spin;
    this.spinV = damp(this.spinV || 0, on ? 9 : 0, 4, dt);
    this.screw.rotation.y += this.spinV * dt;
  }
}

// --------------------------------------------------------------------- ripper
export class Ripper extends Attachment {
  constructor(def) {
    super(def);
    const b = new Builder();
    b.box(0.55, 0.3, 0.5, DARK, 0, -0.22, 0);
    b.cyl(0.085, 0.085, 0.5, DARK, 10, 0, 0, 0, 'x');
    b.box(0.34, 0.4, 0.4, STEEL, 0, -0.5, 0.05);
    b.beam([[-0.02, -0.55], [-0.4, -1.6], [-0.62, -2.0], [-0.78, -1.98], [-0.66, -1.55], [-0.3, -0.5]], 0.2, 0x555b62, 0, 0, 0);
    b.beam([[-0.5, -1.85], [-0.8, -1.98], [-0.92, -2.18], [-0.7, -2.06], [-0.55, -1.95]], 0.16, 0xb9bfc6, 0, 0, 0);
    this.group.add(b.build());
    this.dig = { type: 'ripper', tip: [0, -2.18, 0.92] };
    this.collisionPoints = [[0, -2.1, 0.85, 0.15], [0, -1.4, 0.4, 0.18]];
    this.colliderDefs = [[this.group, 0, -1.3, 0.3, 0.1, 0.9, 0.12, 0]];
    this.trackY = -2.1;
    this.hints = { activate: null, aux1: null, aux2: null };
  }
}

// ------------------------------------------------------------------ compactor
export class Compactor extends Attachment {
  constructor(def) {
    super(def);
    this.plate = new THREE.Group();
    const b = new Builder();
    b.box(0.45, 0.3, 0.45, DARK, 0, -0.22, 0);
    b.cyl(0.085, 0.085, 0.5, DARK, 10, 0, 0, 0, 'x');
    this.group.add(b.build());
    const pb = new Builder();
    pb.box(0.62, 0.42, 0.56, YEL, 0, -0.35, 0);
    pb.box(0.96, 0.1, 0.66, 0x555b62, 0, -0.9, 0);
    pb.box(0.9, 0.04, 0.6, 0x2e3237, 0, -0.97, 0);
    for (const [x, z] of [[-0.35, -0.22], [0.35, -0.22], [-0.35, 0.22], [0.35, 0.22]]) pb.cyl(0.05, 0.05, 0.35, 0x111111, 8, x, -0.7, z);
    this.plate.add(pb.build());
    this.plate.position.set(0, -0.58, 0);
    this.group.add(this.plate);
    this.dig = { type: 'compactor', w: 0.96, d: 0.66, bottom: -1.55 };
    this.collisionPoints = [[0.4, -1.5, 0.25, 0.14], [-0.4, -1.5, 0.25, 0.14], [0.4, -1.5, -0.25, 0.14], [-0.4, -1.5, -0.25, 0.14]];
    this.colliderDefs = [[this.group, 0, -1.2, 0, 0.48, 0.4, 0.33]];
    this.trackY = -1.5;
    this.hints = { activate: 'Vibrate', aux1: null, aux2: null };
  }
  update(dt) {
    if (this.state.vib) { this.plate.position.y = -0.58 + (Math.random() - 0.5) * 0.02; this.plate.position.x = (Math.random() - 0.5) * 0.012; }
    else { this.plate.position.y = -0.58; this.plate.position.x = 0; }
  }
}

// --------------------------------------------------------------------- forks
export class Forks extends Attachment {
  constructor(def) {
    super(def);
    const b = new Builder();
    b.cyl(0.085, 0.085, 0.5, DARK, 10, 0, 0, 0, 'x');
    b.box(1.5, 0.9, 0.12, STEEL, 0, -0.45, -0.1);        // carriage
    b.box(1.5, 0.1, 0.1, YEL, 0, 0.0, -0.1); b.box(1.5, 0.1, 0.1, YEL, 0, -0.9, -0.1);
    b.box(0.2, 0.5, 0.2, STEEL, 0, -0.3, 0.0);           // mount
    for (const sx of [-1, 1]) {
      b.box(0.14, 0.12, 1.5, 0x4a5058, sx * 0.45, -0.9, -0.85);
      b.box(0.14, 0.06, 0.22, 0x4a5058, sx * 0.45, -0.93, -1.7);                         // tapered tip
      b.box(0.14, 0.04, 0.12, 0x4a5058, sx * 0.45, -0.94, -1.82);
      b.box(0.12, 0.7, 0.1, 0x4a5058, sx * 0.45, -0.55, -0.2);                           // vertical heel
    }
    this.group.add(b.build());
    this.dig = { type: 'forks' };
    this.groundBlock = true;
    // points on the underside of the tines: they ride on the ground and stop the boom pushing them into it
    this.collisionPoints = [[0.45, -0.9, -1.75, 0.06], [-0.45, -0.9, -1.75, 0.06], [0.45, -0.9, -1.0, 0.06], [-0.45, -0.9, -1.0, 0.06], [0.45, -0.9, -0.3, 0.06], [-0.45, -0.9, -0.3, 0.06], [0, -0.45, -0.1, 0.3]];
    this.colliderDefs = [[this.group, 0.45, -0.9, -0.95, 0.08, 0.06, 0.95], [this.group, -0.45, -0.9, -0.95, 0.08, 0.06, 0.95], [this.group, 0, -0.45, -0.1, 0.75, 0.45, 0.06]];
    this.trackY = -0.9;
    this.hints = { activate: null, aux1: null, aux2: null };
  }
}

// --------------------------------------------------------------------- magnet
export class Magnet extends Attachment {
  constructor(def) {
    super(def);
    const b = new Builder();
    b.cyl(0.085, 0.085, 0.5, DARK, 10, 0, 0, 0, 'x');
    for (const [x, z] of [[0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) b.rod(new THREE.Vector3(0, -0.15, 0), new THREE.Vector3(x, -0.7, z), 0.015, 0x222222);
    b.cyl(0.5, 0.5, 0.3, STEEL, 20, 0, -0.78, 0);
    b.cyl(0.54, 0.54, 0.08, YEL, 20, 0, -0.62, 0);
    this.group.add(b.build());
    this.glow = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.04, 20), new THREE.MeshBasicMaterial({ color: 0x3a3f45 }));
    this.glow.position.y = -0.95;
    this.group.add(this.glow);
    this.grabber = new Grabber(this);
    this.dig = { type: 'magnet' };
    this.collisionPoints = [[0, -0.95, 0, 0.5]];
    this.colliderDefs = [];
    this.trackY = -0.95;
    this.hints = { activate: 'Magnet (hold)', aux1: null, aux2: null };
    this.on = 0;
  }
  update(dt, c, machine, ctx) {
    const on = c.activate > 0.2 && machine.s.engineOn;
    this.on = damp(this.on, on ? 1 : 0, 10, dt);
    this.glow.material.color.setRGB(0.25 + this.on * 0.1, 0.3 + this.on * 0.5, 0.35 + this.on * 0.9);
    const world = ctx && ctx.world;
    if (!world) return;
    this.state.active = on;
    if (on) {
      const frame = this.group;
      frame.updateWorldMatrix(true, false);
      const S = machine.S;
      _p.set(0, -0.95, 0).applyMatrix4(frame.matrixWorld);
      const px = _p.x, py = _p.y, pz = _p.z;
      for (const b of world.physics.bodies) {
        if (!b.alive || b.grabbed || !b.user.ferrous || b.fixed) continue;
        const d = Math.hypot(b.p[0] - px, b.p[1] - py, b.p[2] - pz);
        if (d < 1.7 * S) {
          b.wake();
          const k = 38 * (1 - d / (1.7 * S));
          b.v[0] += (px - b.p[0]) * k * dt; b.v[1] += (py - b.p[1]) * k * dt + 9.8 * dt; b.v[2] += (pz - b.p[2]) * k * dt;
          if (d < 0.85 * S + b.radius * 0.5 && !this.grabber.held && b.mass < machine.cls.mass * 170) {
            this.grabber.held = b; b.grabbed = true; b.asleep = false;
            _m.compose(_p.set(b.p[0], b.p[1], b.p[2]), _q.set(b.q[0], b.q[1], b.q[2], b.q[3]), _s.set(1, 1, 1));
            this.grabber.rel.copy(frame.matrixWorld).invert().multiply(_m);
            this.grabber.rel.setPosition(0, -1.0 - b.radius * 0.45, 0);   // snap under the plate
            this.grabber.last.set(b.p[0], b.p[1], b.p[2]);
            world.events.push({ type: 'grab', x: b.p[0], y: b.p[1], z: b.p[2] });
          }
        }
      }
    } else if (this.grabber.held) this.grabber.release(world);
    this.grabber.hold(this.group, dt, world);
  }
}

// ------------------------------------------------------------------- registry
export const ATTACHMENTS = [
  { id: 'gp', name: 'Digging Bucket', icon: '🪣', desc: 'General purpose 1.0 m³ bucket with 5 teeth. Digs, loads and backfills.', make: (d) => new BucketAttachment(d), bucket: {}, capacity: 1.0 },
  { id: 'gpthumb', name: 'Bucket + Thumb', icon: '🦞', desc: 'Digging bucket with a hydraulic thumb. Grab logs, pipes and boulders against the bucket.', make: (d) => new BucketAttachment(d), thumb: true, bucket: { color: 0x40464d }, capacity: 1.0 },
  { id: 'trench', name: 'Trenching Bucket', icon: '⛏️', desc: 'Narrow deep bucket for cutting neat trenches for pipes and cable.', make: (d) => new BucketAttachment(d), bucket: { width: 0.55, profile: scaleProfile(GP_PROFILE, 0.9, 1.12), teeth: 3 }, cutPower: 1.1 },
  { id: 'ditch', name: 'Grading Bucket', icon: '📐', desc: 'Wide smooth-lipped bucket for grading, leveling and cleaning ditches.', make: (d) => new BucketAttachment(d), bucket: { width: 2.0, profile: DITCH_PROFILE, teeth: 0, color: 0x424850 }, cutPower: 0.7 },
  { id: 'rock', name: 'Rock Bucket', icon: '🪨', desc: 'Reinforced bucket with long teeth. Slower to fill, but chews through gravel and rubble.', make: (d) => new BucketAttachment(d), bucket: { teeth: 4, toothLen: 0.34, toothW: 0.075, color: 0x2c3036, width: 1.1 }, cutPower: 1.45, capacity: 0.85 },
  { id: 'sieve', name: 'Sieve Bucket', icon: '🥁', desc: 'Skeleton bucket: soil falls through, rocks and clay stay. Great for clearing stones.', make: (d) => new BucketAttachment(d), bucket: { skeleton: true, teeth: 5 }, sieve: true, cutPower: 0.9, capacity: 0.9 },
  { id: 'trt', name: 'Tiltrotator', icon: '🔄', desc: 'Tilts ±45° and rotates 360°. Grade slopes and dig in any direction.', make: (d) => new TiltRotator(d) },
  { id: 'breaker', name: 'Rock Breaker', icon: '🔨', desc: 'Hydraulic hammer. Breaks rock, concrete, asphalt and frozen ground. Hold activate.', make: (d) => new Breaker(d) },
  { id: 'grapple', name: 'Grapple', icon: '🦾', desc: 'Rotating sorting grapple for logs, pipes, crates and boulders.', make: (d) => new Grapple(d) },
  { id: 'auger', name: 'Earth Auger', icon: '🌀', desc: 'Drills neat round holes. Hold activate while lowering onto soft ground.', make: (d) => new Auger(d) },
  { id: 'ripper', name: 'Ripper Tooth', icon: '🦷', desc: 'Single tooth that loosens hard ground, frozen soil and soft rock for the bucket.', make: (d) => new Ripper(d) },
  { id: 'compactor', name: 'Compactor Plate', icon: '🧱', desc: 'Vibrating plate that flattens and compacts fill. Hold activate.', make: (d) => new Compactor(d) },
  { id: 'forks', name: 'Pallet Forks', icon: '🏗️', desc: 'Slide the tines under pallets and lift them. Level the tines with the bucket lever and ride them along the ground.', make: (d) => new Forks(d) },
  { id: 'magnet', name: 'Lifting Magnet', icon: '🧲', desc: 'Hold activate to pick up steel pipes and drums.', make: (d) => new Magnet(d) },
];
export function makeAttachment(id) {
  const d = ATTACHMENTS.find((a) => a.id === id) || ATTACHMENTS[0];
  return d.make(d);
}
