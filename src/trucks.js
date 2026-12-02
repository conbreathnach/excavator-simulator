// Dump trucks: arrive at the loading bay, get loaded by the player, drive away. Also static parked variants.
import * as THREE from 'three';
import { Builder } from './gfx.js';
import { MAT, MAT_COUNT } from './terrain-data.js';
import { clamp, lerp, approach, wrapAngle, damp } from './util.js';

// $ per m3 of loose material
export const PRICE = [8, 8, 6, 7, 12, 14, 18, 3, 12, 14, 4, 6, 16, 10, 7, 4];

const BED = { x0: -1.22, x1: 1.22, z0: -1.35, z1: 3.35, y0: 1.75, y1: 4.2 };
const CAPACITY = 14;   // m3 loose

export function buildTruck(color = 0xe0a21a, accent = 0x222426) {
  const g = new THREE.Group();
  const b = new Builder();
  const steel = 0x3b4046, dark = 0x1b1d20;
  // chassis + frame rails
  b.box(2.3, 0.45, 7.8, dark, 0, 1.05, 0.1);
  b.box(0.3, 0.3, 7.4, steel, -0.7, 0.8, 0.1); b.box(0.3, 0.3, 7.4, steel, 0.7, 0.8, 0.1);
  b.box(2.6, 0.5, 1.4, steel, 0, 0.9, -4.1);                 // front bumper + engine
  b.box(2.2, 1.2, 1.6, color, 0, 1.7, -4.3);                 // hood
  b.box(1.8, 0.7, 0.05, dark, 0, 1.7, -5.12);                // grille
  for (let i = 0; i < 5; i++) b.box(1.7, 0.04, 0.03, 0x777, 0, 1.45 + i * 0.12, -5.15);
  // cab
  b.box(2.5, 2.0, 2.0, color, 0, 2.75, -2.75);
  b.box(2.6, 0.12, 2.4, accent, 0, 3.8, -2.8);               // roof
  b.box(2.3, 0.3, 0.1, dark, 0, 1.95, -3.78);
  // exhaust stacks
  b.cyl(0.07, 0.07, 2.2, 0x111111, 8, 1.35, 2.55, -2.0); b.cyl(0.07, 0.07, 2.2, 0x111111, 8, -1.35, 2.55, -2.0);
  // bed: floor, walls, canopy, ribs
  const bedCol = 0x4c545b;
  b.box(2.8, 0.22, 5.1, bedCol, 0, 1.64, 1.05);
  b.box(0.16, 1.55, 5.1, bedCol, -1.4, 2.45, 1.05); b.box(0.16, 1.55, 5.1, bedCol, 1.4, 2.45, 1.05);
  b.box(2.8, 1.55, 0.16, bedCol, 0, 2.45, -1.45);
  b.box(2.8, 1.25, 0.16, bedCol, 0, 2.3, 3.6);
  b.box(3.0, 0.3, 0.9, bedCol, 0, 3.4, -1.4, -0.35, 0, 0);   // canopy lip
  for (let i = 0; i < 5; i++) { b.box(0.06, 1.3, 0.2, 0x2f353a, -1.5, 2.45, -0.8 + i * 1.0); b.box(0.06, 1.3, 0.2, 0x2f353a, 1.5, 2.45, -0.8 + i * 1.0); }
  b.box(2.9, 0.1, 0.12, 0xd8d8d8, 0, 3.22, 3.6);
  // mudguards
  b.box(0.35, 0.12, 2.0, dark, 1.55, 1.4, -2.7); b.box(0.35, 0.12, 2.0, dark, -1.55, 1.4, -2.7);
  g.add(b.build());
  // glass
  const gb = new Builder();
  gb.plane(2.2, 1.0, 0x7fb4c9, 0, 3.05, -3.76, 0, Math.PI, 0);
  gb.plane(1.6, 0.9, 0x7fb4c9, -1.26, 3.0, -2.75, 0, -Math.PI / 2, 0); gb.plane(1.6, 0.9, 0x7fb4c9, 1.26, 3.0, -2.75, 0, Math.PI / 2, 0);
  g.add(gb.build());
  // lights
  const lb = new Builder();
  lb.box(0.3, 0.2, 0.06, 0xfff2c4, -0.85, 1.55, -5.14, 0, 0, 0, 'emissive'); lb.box(0.3, 0.2, 0.06, 0xfff2c4, 0.85, 1.55, -5.14, 0, 0, 0, 'emissive');
  lb.box(0.3, 0.2, 0.06, 0xd01010, -1.0, 1.3, 3.62, 0, 0, 0, 'emissive'); lb.box(0.3, 0.2, 0.06, 0xd01010, 1.0, 1.3, 3.62, 0, 0, 0, 'emissive');
  g.add(lb.build());
  // wheels (separate, rotate)
  const wheels = [];
  const wb = new Builder();
  wb.cyl(0.78, 0.78, 0.55, 0x151618, 16, 0, 0, 0, 'x');
  wb.cyl(0.42, 0.42, 0.6, 0x9a9ea3, 12, 0, 0, 0, 'x');
  for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; wb.box(0.62, 0.1, 0.12, 0x151618, 0, Math.sin(a) * 0.76, Math.cos(a) * 0.76, a, 0, 0); }
  const wproto = wb.build();
  for (const [x, z, s] of [[-1.3, -3.1, 1], [1.3, -3.1, 1], [-1.3, 1.7, 1.05], [1.3, 1.7, 1.05], [-1.3, 3.1, 1.05], [1.3, 3.1, 1.05]]) {
    const w = wproto.clone(); w.position.set(x, 0.78, z); w.scale.setScalar(s); g.add(w); wheels.push(w);
  }
  // load heap
  const heap = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 7), new THREE.MeshLambertMaterial({ color: 0x6b4f35, flatShading: true }));
  heap.castShadow = true;
  heap.position.set(0, 2.5, 1.0);
  heap.visible = false;
  g.add(heap);
  g.traverse((o) => { if (o.isMesh && o !== heap) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData = { wheels, heap };
  return g;
}

const _v = new THREE.Vector3();

export class Trucks {
  constructor(world) {
    this.world = world;
    this.enabled = true;
    this.state = 'idle';
    this.timer = 4;
    this.group = null;
    this.route = null;
    this.s = 0;
    this.speed = 0;
    this.load = { total: 0, comp: new Float32Array(MAT_COUNT) };
    this.pos = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.cap = CAPACITY;
    this.earned = 0;
    this.delivered = 0;
    this.count = 0;
    this.bay = null;
    this.events = [];
    this.color = 0xe0a21a;
    this.pathIn = []; this.pathOut = [];
    this.stage = '';
    this.fullT = 0;
    this.honk = 0;
    this.kinBase = 200;
    this.loadValue = 0;
    this.inBed = new Map();
  }
  setup(truckCfg, color) {
    this.bay = truckCfg.bay;
    this.pathIn = truckCfg.in; this.pathOut = truckCfg.out;
    this.color = color ?? this.color;
    this.timer = 5;
  }
  get active() { return !!this.group; }
  get fill() { return clamp(this.load.total / this.cap, 0, 1.2); }

  _spawn() {
    const g = buildTruck(this.color);
    this.group = g;
    this.world.scene.add(g);
    // arrival route: in-path ending at the bay; compute origin offset so the bed centre lands on the bay
    const route = [];
    for (const p of this.pathIn) route.push([p.x, p.z]);
    this.route = this._buildRoute(route);
    this.s = 0;
    this.speed = 0;
    this.state = 'arriving';
    this.load.total = 0; this.load.comp.fill(0);
    this.group.userData.heap.visible = false;
    this.count++;
    this._place(0);
    this.events.push({ type: 'truck-arrive' });
  }
  _buildRoute(pts) {
    // cumulative lengths
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, cum, len: cum[cum.length - 1] };
  }
  _sample(route, s) {
    const { pts, cum } = route;
    s = clamp(s, 0, route.len);
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
    const ax = pts[i - 1][0], az = pts[i - 1][1], bx = pts[i][0], bz = pts[i][1];
    return { x: lerp(ax, bx, t), z: lerp(az, bz, t), tx: bx - ax, tz: bz - az };
  }
  _place(dt) {
    const hf = this.world.hf;
    const sm = this._sample(this.route, this.s);
    // heading from a short look-ahead along the route (smooth through bends)
    const la = this._sample(this.route, this.s + 3);
    let dx = la.x - sm.x, dz = la.z - sm.z;
    if (Math.hypot(dx, dz) < 0.2) { dx = sm.tx; dz = sm.tz; }
    let yawT = Math.atan2(-dx, -dz);
    if (this.state === 'loading' || this.state === 'full') yawT = this.yaw;
    if (dt === 0) this.yaw = yawT; else this.yaw += wrapAngle(yawT - this.yaw) * (1 - Math.exp(-5 * dt));
    // while arriving / loading the route end is the bay (bed centre), so the origin sits 1 m ahead of it
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    let ox = sm.x, oz = sm.z;
    if (this.state !== 'leaving') { ox += fx * 1.05; oz += fz * 1.05; }
    // wheel heights
    const c = Math.cos(this.yaw), s2 = Math.sin(this.yaw);
    const pt = (lx, lz) => hf.heightAt(ox + lx * c + lz * s2, oz - lx * s2 + lz * c);
    const hf1 = (pt(-1.3, -3.1) + pt(1.3, -3.1)) / 2, hr = (pt(-1.3, 2.4) + pt(1.3, 2.4)) / 2;
    const hl = (pt(-1.3, -3.1) + pt(-1.3, 2.4)) / 2, hrr = (pt(1.3, -3.1) + pt(1.3, 2.4)) / 2;
    const targetY = (hf1 + hr) / 2;
    const targetP = Math.atan2(hf1 - hr, 5.5), targetR = Math.atan2(hrr - hl, 2.6);
    if (dt === 0) { this.pos.set(ox, targetY, oz); this.pitch = targetP; this.roll = targetR; }
    else {
      const k = 1 - Math.exp(-8 * dt);
      this.pos.x = ox; this.pos.z = oz; this.pos.y += (targetY - this.pos.y) * k;
      this.pitch += (targetP - this.pitch) * k; this.roll += (targetR - this.roll) * k;
    }
    const g = this.group;
    g.position.copy(this.pos);
    g.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    g.updateMatrixWorld(true);
  }

  update(dt, world) {
    this.events.length = 0;
    if (!this.enabled) { if (this.group) this._despawn(); return; }
    if (this.state === 'idle') {
      this.timer -= dt;
      if (this.timer <= 0 && this.pathIn.length) this._spawn();
      this._kin(false);
      return;
    }
    const g = this.group;
    if (this.state === 'arriving') {
      const remaining = this.route.len - this.s;
      const vmax = 6.5;
      const vStop = Math.sqrt(Math.max(0, 2 * 1.6 * remaining));
      const vT = Math.min(vmax, vStop + 0.15);
      this.speed = approach(this.speed, vT, 2.4 * dt);
      this.s += this.speed * dt;
      if (remaining < 0.08) { this.s = this.route.len; this.speed = 0; this.state = 'loading'; this.events.push({ type: 'truck-ready' }); }
    } else if (this.state === 'leaving') {
      this.speed = approach(this.speed, 7.0, 2.0 * dt);
      this.s += this.speed * dt;
      if (this.s >= this.route.len - 0.1) { this._despawn(); return; }
    } else if (this.state === 'loading') {
      this._absorbBodies(dt);
      if (this.load.total >= this.cap) { this.state = 'full'; this.fullT = 1.6; this.honk = 1; this._deliver(); }
    } else if (this.state === 'full') {
      this.fullT -= dt;
      if (this.fullT <= 0) { this._startLeaving(); }
    }
    this._place(dt);
    // wheels
    const rad = 0.78;
    for (const w of g.userData.wheels) w.rotation.x -= (this.speed * dt) / rad;
    this._heap();
    this._kin(true);
    this.honk = Math.max(0, this.honk - dt);
  }

  _startLeaving() {
    const route = [];
    const sm = this._sample(this.route, this.route.len);
    route.push([this.pos.x, this.pos.z]);
    route.push([this.pos.x - Math.sin(this.yaw) * 12, this.pos.z - Math.cos(this.yaw) * 12]);
    for (const p of this.pathOut) route.push([p.x, p.z]);
    this.route = this._buildRoute(route);
    this.s = 0; this.state = 'leaving'; this.speed = 0;
    this.events.push({ type: 'truck-leave' });
  }
  _deliver() {
    let value = 0;
    for (let i = 0; i < MAT_COUNT; i++) value += this.load.comp[i] * PRICE[i];
    value = Math.round(value);
    this.earned += value; this.delivered += this.load.total;
    this.loadValue = value;
    this.events.push({ type: 'delivered', value, vol: this.load.total });
  }
  _despawn() {
    if (this.group) { this.world.scene.remove(this.group); this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); this.group = null; }
    this._kin(false);
    this.state = 'idle'; this.timer = 7 + Math.random() * 5; this.speed = 0;
  }
  _heap() {
    const h = this.group.userData.heap;
    const f = this.fill;
    if (f < 0.02) { h.visible = false; return; }
    h.visible = true;
    const sx = 1.25, sz = 2.3;
    h.position.set(0, 1.78 + 0.15 + 0.5 * Math.min(1, f) * 0.5, 1.0);
    h.scale.set(sx * Math.min(1, 0.45 + f * 0.7), 0.1 + 0.85 * Math.min(1, f) + Math.max(0, f - 1) * 0.5, sz * Math.min(1, 0.5 + f * 0.6));
    // dominant material colour
    let best = MAT.DIRT, bv = 0;
    for (let i = 0; i < MAT_COUNT; i++) if (this.load.comp[i] > bv) { bv = this.load.comp[i]; best = i; }
    const p = this.world.tr.pal;
    h.material.color.setRGB(p[best * 3] * 0.95, p[best * 3 + 1] * 0.95, p[best * 3 + 2] * 0.95);
  }

  /** Called by debris system: does a falling soil clod land in the bed? */
  absorb(x, y, z, vol, mat) {
    if (this.state !== 'loading' && this.state !== 'arriving' && this.state !== 'full') return false;
    if (!this.group) return false;
    const dx = x - this.pos.x, dz = z - this.pos.z;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (lx < BED.x0 || lx > BED.x1 || lz < BED.z0 || lz > BED.z1) return false;
    const ly = y - this.pos.y;
    if (ly > BED.y1 || ly < BED.y0 - 0.3) return false;
    if (ly > BED.y0 + 0.2 + this.fill * 0.9) { /* still above the heap surface: keep falling */ if (ly > BED.y0 + 1.2) return false; }
    if (this.state === 'full') return true; // spill into the (full) bed silently
    this.load.total += vol; this.load.comp[mat] += vol;
    this.events.push({ type: 'soil-in', x, y, z });
    return true;
  }

  _absorbBodies(dt) {
    const world = this.world;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const phys = world.physics;
    for (const b of phys.bodies) {
      if (!b.alive || b.fixed || b.grabbed) continue;
      const dx = b.p[0] - this.pos.x, dz = b.p[2] - this.pos.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const ly = b.p[1] - this.pos.y;
      const inside = lx > BED.x0 && lx < BED.x1 && lz > BED.z0 && lz < BED.z1 && ly > BED.y0 - 0.2 && ly < BED.y1;
      if (!inside) { this.inBed.delete(b.id); continue; }
      const t = (this.inBed.get(b.id) || 0) + dt;
      this.inBed.set(b.id, t);
      if (t > 0.9 && Math.hypot(b.v[0], b.v[1], b.v[2]) < 1.5) {
        let vol = 0.4, mat = MAT.ROCK;
        if (b.kind === 'rock') vol = (4 / 3) * Math.PI * Math.pow(b.user.r, 3) * 0.75 * 1.5;
        else if (b.kind === 'log') vol = 0.9; else if (b.kind === 'barrel') { vol = 0.25; mat = MAT.GRAVEL; } else if (b.kind === 'pipeC') vol = 2.0; else vol = 0.5;
        this.load.total += vol; this.load.comp[mat] += vol;
        world.props.remove(b);
        this.inBed.delete(b.id);
        this.events.push({ type: 'body-in', kind: b.kind });
      }
    }
  }

  /** Update kinematic colliders in the physics world. */
  _kin(on) {
    const phys = this.world.physics;
    const defs = [
      [0, 1.75, 1.05, 1.4, 0.12, 2.6], [-1.42, 2.4, 1.05, 0.1, 0.8, 2.6], [1.42, 2.4, 1.05, 0.1, 0.8, 2.6],
      [0, 2.5, -1.45, 1.4, 1.0, 0.1], [0, 2.3, 3.6, 1.4, 0.7, 0.1], [0, 2.7, -3.2, 1.3, 1.0, 1.35], [0, 1.0, -0.5, 1.15, 0.55, 4.2],
    ];
    for (let i = 0; i < defs.length; i++) {
      if (!on || !this.group) { const k = phys.kin[this.kinBase + i]; if (k) k.on = false; continue; }
      const [x, y, z, hx, hy, hz] = defs[i];
      _v.set(x, y, z).applyMatrix4(this.group.matrixWorld);
      const e = this.group.matrixWorld.elements;
      phys.setKinematic(this.kinBase + i, _v.x, _v.y, _v.z, e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], hx, hy, hz);
    }
  }

  /** Is a sphere (x,y,z,r) inside the truck's solid parts (cab, bed walls/floor, frame)? */
  hitPoint(x, y, z, r) {
    if (!this.group) return false;
    const dx = x - this.pos.x, dz = z - this.pos.z;
    if (dx * dx + dz * dz > 100) return false;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c, ly = y - this.pos.y;
    const boxes = [[0, 1.7, 1.05, 1.4, 0.15, 2.6], [-1.42, 2.4, 1.05, 0.1, 0.8, 2.6], [1.42, 2.4, 1.05, 0.1, 0.8, 2.6], [0, 2.5, -1.45, 1.4, 1.0, 0.1], [0, 2.3, 3.6, 1.4, 0.7, 0.1], [0, 2.7, -3.2, 1.3, 1.0, 1.35], [0, 1.0, -0.5, 1.15, 0.55, 4.2]];
    for (const [bx, by, bz, hx, hy, hz] of boxes) {
      if (Math.abs(lx - bx) < hx + r && Math.abs(ly - by) < hy + r && Math.abs(lz - bz) < hz + r) return true;
    }
    return false;
  }

  /** 2D footprint for machine collision (centre, half extents, yaw) or null. */
  footprint() {
    if (!this.group) return null;
    return { x: this.pos.x - Math.sin(this.yaw) * 0.0, z: this.pos.z, hx: 1.6, hz: 4.4, yaw: this.yaw, cz: -0.6, y: this.pos.y };
  }
  dispose() { this._despawn(); }
}
