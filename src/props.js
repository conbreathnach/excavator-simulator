// Dynamic props bound to the physics engine: boulders, cobbles, crates, barrels, pipes, logs, blocks, cones, bales, tyres.
import * as THREE from 'three';
import { Builder, rockGeometry, SHARED } from './gfx.js';
import { Body, Shapes } from './physics.js';
import { hash01, Rand, clamp } from './util.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

function woodCrate() {
  const b = new Builder();
  const w = 0x9a7347, d = 0x6f5233;
  b.box(0.8, 0.8, 0.8, w);
  for (const [x, z] of [[-0.39, -0.39], [0.39, -0.39], [-0.39, 0.39], [0.39, 0.39]]) b.box(0.06, 0.82, 0.06, d, x, 0, z);
  for (const y of [-0.39, 0.39]) { b.box(0.82, 0.06, 0.82, d, 0, y, 0); }
  for (const s of [-1, 1]) { b.box(0.84, 0.05, 0.02, d, 0, 0, 0.41 * s); b.box(0.02, 0.05, 0.84, d, 0.41 * s, 0, 0); }
  b.box(0.05, 0.8, 0.01, d, 0, 0, 0.405, 0, 0, 0.78); b.box(0.05, 0.8, 0.01, d, 0, 0, 0.405, 0, 0, -0.78);
  return b.build({ shadow: true });
}
function barrel() {
  const b = new Builder();
  b.cyl(0.29, 0.29, 0.9, 0xcfcfcf, 14);
  for (const y of [-0.3, 0, 0.3]) b.cyl(0.305, 0.305, 0.05, 0x9a9a9a, 14, 0, y, 0);
  b.cyl(0.26, 0.26, 0.02, 0xaaaaaa, 14, 0, 0.455, 0);
  b.cyl(0.06, 0.06, 0.03, 0x555555, 8, 0.12, 0.47, 0.05);
  return b.build();
}
function concretePipe() {
  const g = new THREE.Group();
  const col = 0xa9a79f;
  const b = new Builder();
  b.geo(new THREE.CylinderGeometry(0.62, 0.62, 2.4, 18, 1, true).rotateZ(Math.PI / 2), col, null, 'double');
  b.geo(new THREE.CylinderGeometry(0.5, 0.5, 2.4, 18, 1, true).rotateZ(Math.PI / 2), 0x6c6a64, null, 'double');
  for (const s of [-1, 1]) b.geo(new THREE.RingGeometry(0.5, 0.62, 18).rotateY(Math.PI / 2), col, new THREE.Matrix4().makeTranslation(1.2 * s, 0, 0), 'double');
  b.cyl(0.66, 0.66, 0.3, 0xb4b2aa, 18, 1.05, 0, 0, 'x');
  return b.build();
}
function steelPipe() {
  const b = new Builder();
  b.cyl(0.16, 0.16, 6, 0x5d6772, 12, 0, 0, 0, 'x');
  for (const x of [-3, 3]) b.cyl(0.17, 0.17, 0.05, 0x3a424b, 12, x, 0, 0, 'x');
  return b.build();
}
function logGeo() {
  const b = new Builder();
  b.cyl(0.3, 0.33, 4.2, 0x6b4d31, 10, 0, 0, 0, 'x');
  for (const s of [-1, 1]) b.cyl(0.27, 0.27, 0.02, 0xc9a672, 10, 2.1 * s, 0, 0, 'x');
  b.cyl(0.32, 0.32, 0.1, 0x5a3f27, 10, -0.8, 0, 0, 'x');
  return b.build();
}
function jersey() {
  const b = new Builder();
  b.beam([[-0.3, -0.3], [0.3, -0.3], [0.3, -0.18], [0.14, 0.1], [0.1, 0.3], [-0.1, 0.3], [-0.14, 0.1], [-0.3, -0.18]].map(([u, v]) => [u, v]), 1.2, 0xb9b7b0);
  b.box(1.2, 0.04, 0.02, 0xd9d3c8, 0, 0.0, 0.2);
  return b.build();
}
/** Euro-style pallet: 3 runners + deck boards. Local y=0 is the bottom of the runners. */
function palletParts(b, oy = 0) {
  const wood = 0xb08a5a, dark = 0x8c6a42;
  for (const x of [-0.62, 0, 0.62]) b.box(0.14, 0.16, 0.9, dark, x, oy + 0.08, 0);                     // runners
  for (let i = 0; i < 6; i++) b.box(1.36, 0.06, 0.12, wood, 0, oy + 0.19, -0.39 + i * 0.156);           // deck boards
}
/** Pallet stacked with bricks (strapped). Body origin = middle of the whole object (0.82 m tall). */
function palletBricks() {
  const b = new Builder();
  const H = 0.82, oy = -H / 2;
  palletParts(b, oy);
  const top = oy + 0.22;
  for (let r = 0; r < 8; r++) for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) {
    const sh = ((r * 7 + i * 3 + k * 5) % 4) * 0.012;
    b.box(0.31, 0.065, 0.74 / 2 - 0.01, 0xa8503a + (sh * 255 | 0) * 0x010100, -0.34 + i * 0.34, top + 0.0325 + r * 0.075, -0.19 + k * 0.38 * 1.0);
  }
  for (const x of [-0.36, 0.36]) b.box(0.025, 0.6, 0.78, 0x2b2b2d, x * 1.0, top + 0.3, 0);        // straps
  b.box(1.0, 0.005, 0.01, 0x2b2b2d, 0, top + 0.603, 0);
  return b.build();
}
/** Pallet with grey cement sacks. */
function palletBags() {
  const b = new Builder();
  const H = 0.82, oy = -H / 2;
  palletParts(b, oy);
  const top = oy + 0.22;
  for (let r = 0; r < 6; r++) for (let i = 0; i < 2; i++) for (let k = 0; k < 2; k++) {
    const jx = ((r + i + k) % 2) * 0.02;
    b.box(0.62, 0.1, 0.4, r % 2 ? 0xb9b4a6 : 0xc4bfb0, -0.33 + i * 0.66 + jx, top + 0.05 + r * 0.1, -0.2 + k * 0.4);
    b.box(0.4, 0.02, 0.2, 0x2f6fb0, -0.33 + i * 0.66 + jx, top + 0.095 + r * 0.1, -0.2 + k * 0.4);   // printed label
  }
  return b.build();
}

function cone() {
  const b = new Builder();
  b.box(0.36, 0.04, 0.36, 0x222222, 0, -0.3, 0);
  b.cyl(0.02, 0.13, 0.56, 0xff6a1a, 10, 0, 0, 0);
  b.cyl(0.075, 0.085, 0.09, 0xf4f4f0, 10, 0, 0.06, 0);
  return b.build();
}
function bale() {
  const b = new Builder();
  b.cyl(0.7, 0.7, 1.2, 0xd2b45a, 14, 0, 0, 0, 'x');
  for (const x of [-0.2, 0.2]) b.cyl(0.705, 0.705, 0.03, 0x4a4a48, 14, x, 0, 0, 'x');
  return b.build();
}
function tire() {
  const b = new Builder();
  b.geo(new THREE.TorusGeometry(0.42, 0.2, 8, 16).rotateY(Math.PI / 2), 0x1b1b1d);
  b.cyl(0.25, 0.25, 0.2, 0x555555, 10, 0, 0, 0, 'x');
  return b.build();
}

/** Pallet + palletised load as one rigid body: runner feet leave 0.16 m of fork clearance under the deck. */
function palletShape(loadHx, loadHy, loadHz) {
  const PH = 0.22, H = PH + 2 * loadHy, bottom = -H / 2;
  const s = [];
  for (const x of [-0.62, 0, 0.62]) for (const z of [-0.36, -0.18, 0, 0.18, 0.36]) s.push(x, bottom + 0.07, z, 0.07);
  const box = Shapes.box(loadHx, loadHy, loadHz, 0.4);
  const cy = bottom + PH + loadHy;
  for (let i = 0; i < box.s.length; i += 4) s.push(box.s[i], box.s[i + 1] + cy, box.s[i + 2], box.s[i + 3]);
  return { s, hx: 0.68, hy: H / 2, hz: 0.45 };
}

/** Visual kind registry. `mk` returns a Group with merged meshes (we extract geometry). */
const KINDS = {
  crate: { mk: woodCrate, shape: () => Shapes.box(0.4, 0.4, 0.4), mass: 90, e: 0.1, f: 0.6, rollK: 0.6, cap: 60, grab: true },
  barrel: { mk: barrel, shape: () => Shapes.cylY(0.29, 0.45), mass: 55, e: 0.3, f: 0.5, rollK: 0.04, cap: 100, grab: true, ferrous: true, tint: [0xc0392b, 0x1f6fb5, 0x2e8b3d, 0xe0a800, 0x6b6b6b, 0xd9541e] },
  pipeC: { mk: concretePipe, shape: () => Shapes.cylAxis(0.62, 1.2, 'x'), mass: 900, e: 0.05, f: 0.6, rollK: 0.02, cap: 40, grab: true },
  pipeS: { mk: steelPipe, shape: () => Shapes.cylAxis(0.16, 3, 'x'), mass: 250, e: 0.1, f: 0.4, rollK: 0.02, cap: 50, grab: true, ferrous: true },
  log: { mk: logGeo, shape: () => Shapes.cylAxis(0.32, 2.1, 'x'), mass: 420, e: 0.05, f: 0.6, rollK: 0.025, cap: 80, grab: true },
  block: { mk: jersey, shape: () => Shapes.box(0.6, 0.3, 0.3), mass: 700, e: 0.05, f: 0.7, rollK: 0.8, cap: 50, grab: true },
  cone: { mk: cone, shape: () => Shapes.cylY(0.16, 0.28), mass: 3, e: 0.3, f: 0.5, rollK: 0.1, cap: 100, grab: true },
  bale: { mk: bale, shape: () => Shapes.cylAxis(0.7, 0.6, 'x'), mass: 350, e: 0.05, f: 0.6, rollK: 0.02, cap: 40, grab: true },
  tire: { mk: tire, shape: () => Shapes.cylAxis(0.55, 0.22, 'x'), mass: 120, e: 0.3, f: 0.8, rollK: 0.02, cap: 40, grab: true },
  palletBricks: { mk: palletBricks, shape: () => palletShape(0.5, 0.3, 0.38), mass: 650, e: 0.05, f: 0.7, rollK: 0.9, cap: 12, grab: true },
  palletBags: { mk: palletBags, shape: () => palletShape(0.66, 0.3, 0.4), mass: 600, e: 0.05, f: 0.7, rollK: 0.9, cap: 12, grab: true },
};

export class Props {
  /**
   * @param {THREE.Scene} scene
   * @param {Physics} physics
   * @param {Heightfield} hf
   * @param {object} style { rocks: [hex...] }
   */
  constructor(scene, physics, hf, style = {}, rng = new Rand(1)) {
    this.scene = scene; this.physics = physics; this.hf = hf; this.rng = rng;
    this.group = new THREE.Group();
    this.group.name = 'props';
    scene.add(this.group);
    this.rockColors = (style.rocks || [0x7a766f, 0x8a857c, 0x6b6660, 0x9a8f80]).map((h) => new THREE.Color(h));
    this.kinds = new Map();
    this.rockMat = new THREE.MeshLambertMaterial({ flatShading: true });
    // rock visual variants
    this.rockVariants = [];
    for (let i = 0; i < 4; i++) {
      const g = rockGeometry(100 + i * 17, i < 2 ? 1 : 0, 0.32, 0.72 + i * 0.06);
      const mesh = new THREE.InstancedMesh(g, this.rockMat, 220);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(220 * 3), 3);
      mesh.count = 0; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      this.group.add(mesh);
      this.rockVariants.push({ mesh, bodies: [] });
    }
    this.n = 0;
    this.events = [];       // {type:'break', x,y,z, size}
    this.onBreak = null;
    physics.onBodyHit = (b, speed, c) => this._hit(b, speed, c);
    this.soundHits = [];
  }

  _kind(name) {
    let k = this.kinds.get(name);
    if (k) return k;
    const def = KINDS[name];
    const grp = def.mk();
    // merge children into one mesh per material (usually 1-2)
    const parts = [];
    grp.traverse((o) => { if (o.isMesh) parts.push(o); });
    const meshes = parts.map((o) => {
      const mesh = new THREE.InstancedMesh(o.geometry, o.material === SHARED.double ? SHARED.double : o.material, def.cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(def.cap * 3), 3);
      mesh.count = 0; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    });
    k = { def, meshes, bodies: [] };
    this.kinds.set(name, k);
    return k;
  }

  /** Spawn a rock. r = radius (m). */
  rock(x, z, r, opts = {}) {
    const rng = this.rng;
    const vi = opts.variant ?? ((rng.next() * 4) | 0);
    const v = this.rockVariants[vi];
    if (v.bodies.length >= 220) return null;
    const flat = 0.72 + vi * 0.06;
    const shape = Shapes.sphere(r * 0.86);
    const mass = 2200 * (4 / 3) * Math.PI * r * r * r * flat;
    const b = new Body(shape, mass, { kind: 'rock', restitution: 0.18, friction: 0.75, rollK: 0.28, hp: r > 0.2 ? r * 26 : 0, user: { prop: 'rock', vi, r, grab: r < 1.0, rot: [rng.range(0.9, 1.15), 1, rng.range(0.9, 1.15)] } });
    const y = opts.y ?? this.hf.heightAt(x, z) + (opts.drop ?? 0) + r * (opts.embed != null ? 1 - opts.embed : 0.8);
    const q = opts.q || new THREE.Quaternion().setFromEuler(new THREE.Euler(rng.next() * 6.28, rng.next() * 6.28, rng.next() * 6.28)).toArray();
    this.physics.addBody(b, x, y, z, q);
    b.user.slot = v.bodies.length; v.bodies.push(b);
    const c = this.rockColors[(rng.next() * this.rockColors.length) | 0];
    const t = 0.75 + rng.next() * 0.5;
    b.user.color = [c.r * t, c.g * t, c.b * t];
    if (opts.fixed) { b.fixed = true; b.user.embed = opts.embed ?? 0.45; b.user.sph = this.physics.addStaticSphere(x, y, z, r * 0.9, 'rock'); }
    else if (opts.sleep) { b.asleep = true; }
    return b;
  }

  /** Spawn a dynamic prop by kind name. */
  prop(name, x, z, opts = {}) {
    const k = this._kind(name);
    if (k.bodies.length >= k.def.cap) return null;
    const def = k.def;
    const b = new Body(def.shape(), def.mass, { kind: name, restitution: def.e, friction: def.f, rollK: def.rollK, user: { prop: name, grab: def.grab, ferrous: !!def.ferrous } });
    const yaw = opts.yaw ?? this.rng.next() * 6.28;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(opts.rx || 0, yaw, opts.rz || 0, 'YXZ')).toArray();
    const y = opts.y ?? this.hf.heightAt(x, z) + (opts.drop ?? 0.5);
    this.physics.addBody(b, x, y, z, q);
    b.user.slot = k.bodies.length; k.bodies.push(b);
    if (def.tint) { const c = _c.setHex(opts.tint ?? def.tint[(this.rng.next() * def.tint.length) | 0]); b.user.color = [c.r, c.g, c.b]; }
    else b.user.color = [1, 1, 1];
    if (opts.sleep) b.asleep = true;
    return b;
  }

  remove(b) {
    this.physics.removeBody(b);
    const kindName = b.user.prop;
    const list = kindName === 'rock' ? this.rockVariants[b.user.vi].bodies : this.kinds.get(kindName).bodies;
    const i = b.user.slot;
    const last = list[list.length - 1];
    list[i] = last; last.user.slot = i; list.pop();
    last.moved = true;
    b.alive = false;
    if (b.grabbedBy) { b.grabbedBy = null; }
  }

  /** Write instance matrices for moved bodies and set counts. */
  sync() {
    for (const v of this.rockVariants) {
      const bs = v.bodies, mesh = v.mesh;
      mesh.count = bs.length;
      const ic = mesh.instanceColor.array;
      let dirty = false;
      for (let i = 0; i < bs.length; i++) {
        const b = bs[i];
        if (!b.moved) continue;
        b.moved = false; dirty = true;
        const R = b.user.r, sc = b.user.rot;
        _q.set(b.q[0], b.q[1], b.q[2], b.q[3]);
        _p.set(b.p[0], b.p[1], b.p[2]);
        _s.set(R * sc[0], R * 0.8 * sc[1], R * sc[2]);
        _m.compose(_p, _q, _s);
        mesh.setMatrixAt(i, _m);
        ic[i * 3] = b.user.color[0]; ic[i * 3 + 1] = b.user.color[1]; ic[i * 3 + 2] = b.user.color[2];
      }
      if (dirty) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
    }
    for (const k of this.kinds.values()) {
      const bs = k.bodies;
      for (const mesh of k.meshes) {
        mesh.count = bs.length;
        const ic = mesh.instanceColor.array;
        let dirty = false;
        for (let i = 0; i < bs.length; i++) {
          const b = bs[i];
          if (!b.moved) continue;
          dirty = true;
          _q.set(b.q[0], b.q[1], b.q[2], b.q[3]);
          _p.set(b.p[0], b.p[1], b.p[2]);
          _s.set(1, 1, 1);
          _m.compose(_p, _q, _s);
          mesh.setMatrixAt(i, _m);
          ic[i * 3] = b.user.color[0]; ic[i * 3 + 1] = b.user.color[1]; ic[i * 3 + 2] = b.user.color[2];
        }
        if (dirty) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
      }
      for (const b of bs) b.moved = false;
    }
  }

  _hit(b, speed, c) {
    if (speed < 2.2) return;
    this.soundHits.push({ x: b.p[0], y: b.p[1], z: b.p[2], v: speed, kind: b.kind, terrain: c.terrain });
    if (this.soundHits.length > 12) this.soundHits.shift();
  }

  /** Damage a rock (hammer hit or heavy impact). Returns true if destroyed. */
  damage(b, amount, fx) {
    if (!b.alive || b.kind !== 'rock' || b.hp <= 0) return false;
    b.hp -= amount;
    b.asleep = false; b.fixed = false;
    if (b.hp > 0) return false;
    this.breakRock(b, fx);
    return true;
  }

  breakRock(b, fx) {
    const r = b.user.r;
    const x = b.p[0], y = b.p[1], z = b.p[2];
    this.remove(b);
    this.events.push({ type: 'break', x, y, z, size: r });
    if (this.onBreak) this.onBreak(x, y, z, r);
    if (r > 0.3) {
      const n = r > 0.7 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.28 + this.rng.next();
        const rr = r * (0.52 + this.rng.next() * 0.15);
        const f = this.rock(x + Math.cos(a) * r * 0.4, z + Math.sin(a) * r * 0.4, rr, { y: y + 0.1 + i * 0.05, variant: (this.rng.next() * 4) | 0 });
        if (f) { f.v[0] = Math.cos(a) * 1.6; f.v[2] = Math.sin(a) * 1.6; f.v[1] = 1 + this.rng.next(); f.hp = rr > 0.2 ? rr * 22 : 0; }
      }
    }
    // gravel bits
    if (fx && fx.chips) for (let i = 0; i < 6; i++) fx.chips(x, y, z, r);
  }

  /** Apply hammer damage to everything within radius of a point. */
  hammer(x, y, z, rad, power, fx) {
    const near = this.physics.queryBodies(x, y, z, rad);
    let hit = false;
    for (const b of near) {
      if (b.kind === 'rock' && b.hp > 0) { this.damage(b, power * 1.0, fx); hit = true; }
      else if (b.alive && !b.fixed) {
        // knock others around
        b.wake();
        b.v[1] += 1.2; b.v[0] += (b.p[0] - x) * 1.5; b.v[2] += (b.p[2] - z) * 1.5;
      }
    }
    return hit;
  }

  count() { let n = 0; for (const v of this.rockVariants) n += v.bodies.length; for (const k of this.kinds.values()) n += k.bodies.length; return n; }
  clear() {
    for (const b of [...this.physics.bodies]) this.physics.removeBody(b);
    for (const v of this.rockVariants) { v.bodies.length = 0; v.mesh.count = 0; }
    for (const k of this.kinds.values()) { k.bodies.length = 0; for (const m of k.meshes) m.count = 0; }
  }
  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
  }
}
