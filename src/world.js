// The World: owns the terrain, physics, props, scenery, sky, water, particles, digging and trucks for one loaded map.
import * as THREE from 'three';
import { Heightfield, MAT, MATS } from './terrain-data.js';
import { TerrainRenderer, makeNoiseTexture } from './terrain-render.js';
import { Decor } from './decor.js';
import { Water } from './water.js';
import { Sky } from './sky.js';
import { Physics } from './physics.js';
import { Props } from './props.js';
import { Scenery } from './scenery.js';
import { PointSystem, DebrisSystem } from './particles.js';
import { DigSystem } from './dig.js';
import { Trucks } from './trucks.js';
import { Excavator } from './excavator.js';
import { MapCtx } from './mapgen.js';
import { MAP_BY_ID } from './maps.js';
import { makeLoadout } from './loadout.js';
import { Rand, clamp, wrapAngle } from './util.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

export class World {
  constructor(scene, renderer, quality) {
    this.scene = scene;
    this.renderer = renderer;
    this.q = quality;
    this.group = new THREE.Group();
    this.group.name = 'world';
    scene.add(this.group);
    this.time = 0;
    this.toasts = [];
    this.events = [];
    this.stats = { dug: 0, moved: 0, earned: 0, delivered: 0 };
    this._relT = 0;
    this._rel = 0;
    this.built = false;
    this.gravity = 9.81;
  }

  async build(mapId, seed, machineOpts, onProgress = () => {}) {
    const def = (this.def = MAP_BY_ID[mapId] || MAP_BY_ID.countryside);
    this.seed = seed >>> 0;
    const q = this.q;
    onProgress(0.02, 'Surveying terrain');
    await tick();
    const SIZE = 256;
    const hf = (this.hf = new Heightfield(q.cells, SIZE, 32));
    hf.palette = def.palette.slice();
    hf.grassAlt = def.grassAlt;
    this.gravity = def.gravity;
    this.physics = new Physics(hf);
    this.physics.gravity = def.gravity;
    this.rng = new Rand(this.seed ^ 0x1234567);
    this.scenery = new Scenery(this.scene, this.physics, hf, this.rng.fork(9));
    this.group.add(this.scenery.group);
    this.props = new Props(this.scene, this.physics, hf, { rocks: def.rocks }, this.rng.fork(3));
    onProgress(0.1, 'Generating ' + def.name);
    await tick();
    const ctx = (this.ctx = new MapCtx(this, this.seed));
    def.gen(ctx);
    // palette for particles etc. is derived by the renderer
    onProgress(0.5, 'Building scenery');
    await tick();
    this.scenery.finalize(def.treeTint);
    this.spawn = ctx.spawn;
    onProgress(0.6, 'Building terrain meshes');
    await tick();
    const noiseTex = makeNoiseTexture(256);
    this.tr = new TerrainRenderer(hf, this.scene, {
      noiseTex, lod0: q.lod0, lod1: q.lod1, viewDist: q.viewDist, castShadow: q.shadows > 0 && q.terrainShadows, triplanar: q.triplanar,
    });
    this.group.add(this.tr.group);
    this.tr.buildAll();
    onProgress(0.75, 'Planting details');
    await tick();
    this.decor = new Decor(hf, this.scene, { pebbleRadius: q.pebbleRadius, grassRadius: q.grassRadius, density: q.decorDensity }, { ...def.decor, stones: def.stones });
    this.water = new Water(hf, this.scene);
    this.water.setOutside(def.id === 'coast');
    // far ground beyond the rim hills so the area outside the map is not a void
    this.far = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8a9a7a }));
    this.far.position.y = -16;
    this.far.renderOrder = -5;
    this.group.add(this.far);
    this.sky = new Sky(this.scene, this.renderer, { time: def.time, style: def.sky, shadows: q.shadows, rainCount: q.rain, snowCount: q.snow });
    this.sky.setWeather(def.weather, true);
    // particles
    this.dust = new PointSystem(q.dust);
    this.sparks = new PointSystem(260, { additive: true, soft: 1 });
    this.debris = new DebrisSystem(q.debris);
    this.debris.setPalette(this.tr.pal);
    this.group.add(this.dust.points, this.sparks.points, this.debris.mesh);
    this.debris.hooks.heightAt = (x, z) => hf.heightAt(x, z);
    this.debris.hooks.onLand = (x, z, vol, mat, forced, prot) => { hf.deposit(x, z, vol, mat, 0, !!prot); };
    this.debris.hooks.absorb = (x, y, z, vol, mat) => this.trucks.absorb(x, y, z, vol, mat);
    this.debris.hooks.onChipHit = (x, y, z, v, mat) => this.events.push({ type: 'chip', x, y, z, v, mat });
    this.dig = new DigSystem(hf, { dust: this.dust, sparks: this.sparks, debris: this.debris }, this.tr.pal);
    this.dig.hooks.hitBodies = (x, y, z, r, power) => {
      const hit = this.props.hammer(x, y, z, r, power, { chips: (cx, cy, cz, rr) => this._rockChips(cx, cy, cz, rr) });
      if (hit) this.events.push({ type: 'rockhit', x, y, z });
    };
    this.props.onBreak = (x, y, z, r) => {
      this.events.push({ type: 'rockbreak', x, y, z, size: r });
      this._rockChips(x, y, z, r);
      this.dig._dust(x, y, z, MAT.ROCK, 8, 1.4, 1.2);
      if (r < 0.28) hf.deposit(x, z, (4 / 3) * Math.PI * r ** 3 * 1.4, MAT.GRAVEL);
    };
    onProgress(0.88, 'Starting the machine');
    await tick();
    // trucks
    this.trucks = new Trucks(this);
    this.trucks.setup(ctx.truck, def.id === 'quarry' ? 0xe0a21a : def.id === 'city' ? 0xf0f0f0 : def.id === 'mars' ? 0xe9ecef : 0xe0a21a);
    this.trucks.enabled = this.q.trucks !== false;
    // machine
    this.machine = new Excavator(machineOpts);
    this.scene.add(this.machine.root);
    this.machine.placeAt(this.spawn.x, this.spawn.z, this.spawn.yaw, hf);
    this.machine.setAttachment(makeLoadout(machineOpts.loadout));
    this.dig.clearLoad();
    this.machineCtx = { terrain: hf, world: this, blocked: (x, z, yaw, m) => this.machineBlocked(x, z, yaw, m), jointBlocked: (m) => this.jointBlocked(m), toolPen: (m, out) => this.toolPen(m, out) };
    this.kinUsed = 0; this.attKinUsed = 0;
    // settle props
    this.props.sync();
    this.physics.releaseCheck();
    hf.dirtyList.length = 0;
    this.decor.update(new THREE.Vector3(this.spawn.x, 0, this.spawn.z), 1, 0, 200);
    this.built = true;
    onProgress(1, 'Ready');
    await tick();
    return this;
  }

  _rockChips(x, y, z, r) {
    const n = Math.min(10, 4 + Math.floor(r * 8));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = 1.5 + Math.random() * 3.5;
      this.debris.spawnChip(x, y + 0.1, z, Math.cos(a) * s, 2 + Math.random() * 4, Math.sin(a) * s, MAT.ROCK, 0.03 + Math.random() * 0.06, 4 + Math.random() * 3);
    }
  }

  toast(text, kind = 'info') { this.toasts.push({ text, kind }); }

  // ---------------------------------------------------------------- update
  update(dt, ctl, camPos) {
    if (!this.built) return;
    dt = Math.min(dt, 1 / 20);
    this.time += dt;
    const m = this.machine, hf = this.hf;
    m._night = this.sky.getDarkness();
    m.update(dt, ctl, this.machineCtx);
    this._syncColliders(dt);
    this.dig.update(dt, m, ctl);
    // slumping
    const pend = hf.relaxPending;
    if (pend > 0) hf.relax(pend > 40000 ? 12000 : pend > 8000 ? 6000 : 3000);
    // physics
    this.physics.step(dt);
    this._rel += dt;
    if (this._rel > 0.2) { this._rel = 0; this.physics.releaseCheck(); }
    this.props.sync();
    for (const h of this.props.soundHits) this.events.push({ type: 'bodyhit', ...h });
    this.props.soundHits.length = 0;
    // fx
    this.debris.update(dt, this.gravity);
    this.dust.update(dt, null);
    this.sparks.update(dt, (x, z) => hf.heightAt(x, z));
    // trucks
    this.trucks.update(dt, this);
    for (const e of this.trucks.events) {
      if (e.type === 'delivered') { this.toast(`Truck loaded: ${e.vol.toFixed(1)} m³  +$${e.value}`, 'money'); this.events.push({ type: 'truckfull' }); }
      else if (e.type === 'truck-arrive') this.toast('A dump truck is arriving - load it up!', 'info');
      else if (e.type === 'truck-ready') this.toast('Truck in position', 'info');
    }
    this.stats.dug = this.dig.stats.dug; this.stats.moved = this.dig.stats.moved;
    this.stats.earned = this.trucks.earned; this.stats.delivered = this.trucks.delivered;
    // dig events → global events
    for (const e of this.dig.events) this.events.push(e);
    this.dig.events.length = 0;
    // utility strike
    if (this._utilHit > 0) this._utilHit -= dt;
  }

  visuals(dt, camPos, camera) {
    const m = this.machine;
    const fp = m.root.position;
    this.sky.update(dt, camPos, fp, this.time);
    if (this.far) { this.far.position.x = camPos.x; this.far.position.z = camPos.z; this.far.material.color.copy(this.sky.fog.color).multiplyScalar(0.82); }
    this.tr.update(camPos);
    this.decor.update(camPos, dt, this.time);
    this.water.update(dt, this.time, this.sky);
    this.scenery.update(dt, this.time, this.sky.getDarkness());
    this._cullT = (this._cullT || 0) + dt;
    if (this._cullT > 0.4) { this._cullT = 0; this.scenery.cull(camPos, this.q.viewDist); }
    if (camera) { const h = this.renderer.getSize(new THREE.Vector2()).y; this.dust.setScale(h * this.renderer.getPixelRatio(), camera.fov); this.sparks.setScale(h * this.renderer.getPixelRatio(), camera.fov); }
    const l = this.sky.hemi.color;
    const amb = 0.55 + 0.45 * (1 - this.sky.getDarkness());
    this.dust.setTint(amb * l.r, amb * l.g, amb * l.b);
  }

  _syncColliders(dt) {
    const m = this.machine, ph = this.physics;
    let n = 0;
    m.forEachCollider((i, cx, cy, cz, a0, a1, a2, a3, a4, a5, a6, a7, a8, hx, hy, hz) => { ph.setKinematic(i, cx, cy, cz, a0, a1, a2, a3, a4, a5, a6, a7, a8, hx, hy, hz); n++; });
    const att = m.attachment;
    let an = 0;
    if (att && att.colliderDefs && att.colliderDefs.length) {
      // dynamic colliders may change count (e.g. magnet off) -> only enabled ones
      m.forEachCollider((i, cx, cy, cz, a0, a1, a2, a3, a4, a5, a6, a7, a8, hx, hy, hz) => { ph.setKinematic(i, cx, cy, cz, a0, a1, a2, a3, a4, a5, a6, a7, a8, hx, hy, hz); an++; }, att.colliderDefs, 20);
    }
    for (let i = an; i < this.attKinUsed; i++) { const k = ph.kin[20 + i]; if (k) k.on = false; }
    this.attKinUsed = an;
  }

  // ------------------------------------------------------------ collisions
  machineBlocked(x, z, yaw, m) {
    const hf = this.hf, S = m.S, half = hf.size / 2 - 8;
    if (Math.abs(x) > half || Math.abs(z) > half) return true;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    // water depth at the track corners
    if (hf.waterLevel > -1000) {
      const gxw = m.geom.gauge / 2, gzw = m.geom.trackLen / 2 + 0.25;
      for (const [lx, lz] of [[-gxw, -gzw], [gxw, -gzw], [-gxw, gzw], [gxw, gzw], [0, 0]]) {
        const px = x + lx * S * c + lz * S * s, pz = z - lx * S * s + lz * S * c;
        if (hf.waterLevel - hf.heightAt(px, pz) > 0.95 * S) return true;
      }
    }
    const y = m.s.y;
    // undercarriage footprint
    const gm = m.geom;
    if (this.physics.footprintStatic(x, z, gm.footHW * S, gm.footHL * S, yaw, y + 0.1, y + 1.15 * S)) return true;
    // house footprint (tail swing)
    const hy = yaw + m.s.swing;
    const hs = Math.sin(hy), hc = Math.cos(hy);
    const hcz = (gm.houseFront + gm.houseRear) / 2, hhl = (gm.houseRear - gm.houseFront) / 2 + 0.15;
    if (this.physics.footprintStatic(x + hs * hcz * S, z + hc * hcz * S, (gm.houseHW + 0.1) * S, hhl * S, hy, y + 1.2 * S, y + (3.3 + gm.cabRise) * S)) return true;
    // truck
    const fp = this.trucks.footprint();
    if (fp) {
      const tc = Math.cos(fp.yaw), ts = Math.sin(fp.yaw);
      const cx = fp.x + ts * 0.6, cz = fp.z + tc * 0.6;
      if (obb2(x, z, 1.75 * S, 2.45 * S, yaw, cx, cz, fp.hx, fp.hz, fp.yaw)) return true;
    }
    return false;
  }

  /** Depth (m) of each tool collision point below the terrain surface (> 0 = underground); null for tools that may dig. */
  toolPen(m, out = this._tpOut || (this._tpOut = [])) {
    const att = m.attachment;
    if (!att || !att.groundBlock || !att.collisionPoints) return null;
    const hf = this.hf, S = m.S, pts = att.collisionPoints, P = this._jp || (this._jp = new THREE.Vector3());
    out.length = pts.length;
    att.group.updateWorldMatrix(true, false);
    const fe = att.group.matrixWorld.elements, fs = Math.hypot(fe[0], fe[1], fe[2]);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      P.set(p[0], p[1], p[2]).applyMatrix4(att.group.matrixWorld);
      out[i] = hf.heightAt(P.x, P.z) - (P.y - (p[3] ?? 0.2) * fs);
    }
    return out;
  }

  /** Veto joint motion if the arm, tool or tail would hit something solid. */
  jointBlocked(m) {
    const o = this.dig.out;
    const S = m.S;
    if (o.hardPen > 0.05) { o.hard = Math.max(o.hard, 0.6); m.s.blocked = 0.2; return true; }
    const ph = this.physics;
    const P = this._jp || (this._jp = new THREE.Vector3());
    const test = (grp, x, y, z, r) => {
      const ge = grp.matrixWorld.elements;
      P.set(x, y, z).applyMatrix4(grp.matrixWorld);
      const tag = ph.pointStatic(P.x, P.y, P.z, r * Math.hypot(ge[0], ge[1], ge[2]));
      if (tag) { if (tag === 'utility') this._utilityStrike(P); return true; }
      return this.trucks.hitPoint ? this.trucks.hitPoint(P.x, P.y, P.z, r * Math.hypot(ge[0], ge[1], ge[2])) : false;
    };
    const gm = m.geom;
    for (const f of [0.32, 0.56, 0.81]) if (test(m.boom, 0, 0.5, -gm.boomLen * f, 0.3)) return true;
    for (const f of [0.17, 0.5, 0.85]) if (test(m.arm, 0, 0, -gm.armLen * f, 0.28)) return true;
    // tool
    const att = m.attachment;
    const pts = att && att.collisionPoints ? att.collisionPoints : DEFAULT_TOOL_POINTS;
    const toolFrame = att ? att.group : m.toolMount;
    for (const p of pts) if (test(toolFrame, p[0], p[1], p[2], p[3] ?? 0.2)) return true;
    if (att && att.adapter) for (const p of att.adapter.collisionPoints) if (test(att.adapter.group, p[0], p[1], p[2], p[3] ?? 0.2)) return true;
    // tail swing
    for (const [x, y, z] of [[1.4, 0.9, gm.tailZ + 0.08], [-1.4, 0.9, gm.tailZ + 0.08], [0, 0.9, gm.tailZ + 0.33], [1.5, 0.6, -1.8], [-1.6, 0.6, -1.7]]) if (test(m.house, x, y, z, 0.3)) return true;
    return false;
  }

  _utilityStrike(p) {
    if (this._utilHit > 0) return;
    this._utilHit = 3;
    this.toast('⚠ Utility strike! You hit a buried line.', 'warn');
    this.events.push({ type: 'clang', x: p.x, y: p.y, z: p.z, power: 1 });
  }

  /** Surface height under the tool tip etc. */
  dispose() {
    this.scene.remove(this.group);
    try { this.tr && this.tr.dispose(); this.decor && this.decor.dispose(); this.water && this.water.dispose(); this.sky && this.sky.dispose(); this.props && this.props.dispose(); this.scenery && this.scenery.dispose(); this.trucks && this.trucks.dispose(); } catch (e) { console.warn(e); }
    if (this.machine) { this.scene.remove(this.machine.root); this.machine.dispose(); }
    for (const o of [this.dust && this.dust.points, this.sparks && this.sparks.points, this.debris && this.debris.mesh]) o && o.parent && o.parent.remove(o);
  }
}

const G_HALF_W = 1.3 + 0.3 + 0.1;
const DEFAULT_TOOL_POINTS = [[0, -1.2, 0, 0.18], [0, -0.7, -0.5, 0.2], [0.5, -0.6, 0, 0.15], [-0.5, -0.6, 0, 0.15]];

/** 2D OBB vs OBB overlap (SAT). */
function obb2(ax, az, ahx, ahz, ayaw, bx, bz, bhx, bhz, byaw) {
  const ac = Math.cos(ayaw), as = Math.sin(ayaw), bc = Math.cos(byaw), bs = Math.sin(byaw);
  const A = [[ac, -as], [as, ac]], B = [[bc, -bs], [bs, bc]];
  const dx = bx - ax, dz = bz - az;
  for (const ax2 of [A[0], A[1], B[0], B[1]]) {
    const ra = ahx * Math.abs(A[0][0] * ax2[0] + A[0][1] * ax2[1]) + ahz * Math.abs(A[1][0] * ax2[0] + A[1][1] * ax2[1]);
    const rb = bhx * Math.abs(B[0][0] * ax2[0] + B[0][1] * ax2[1]) + bhz * Math.abs(B[1][0] * ax2[0] + B[1][1] * ax2[1]);
    if (Math.abs(dx * ax2[0] + dz * ax2[1]) > ra + rb) return false;
  }
  return true;
}
