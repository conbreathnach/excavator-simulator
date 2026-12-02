// Static scenery: buildings (procedural window shader), trees (instanced + wind), containers, fences, crane, lamps...
import * as THREE from 'three';
import { Builder, SHARED } from './gfx.js';
import { Rand, hash01, clamp } from './util.js';

const CELL = 64;

// ---------------------------------------------------------------- materials
const winUniforms = { uNight: { value: 0 } };
export const sceneryUniforms = { time: { value: 0 }, night: winUniforms.uNight };

function buildingMaterial(kind) {
  const P = {
    office: { win: [2.6, 3.4], frac: [0.14, 0.86, 0.2, 0.8], glass: [0.16, 0.24, 0.32], ground: 3.2 },
    apt: { win: [3.1, 3.0], frac: [0.28, 0.72, 0.26, 0.74], glass: [0.12, 0.17, 0.22], ground: 2.0 },
    ind: { win: [7.0, 8.0], frac: [0.2, 0.8, 0.7, 0.9], glass: [0.14, 0.18, 0.22], ground: 3.6 },
    house: { win: [3.4, 2.7], frac: [0.3, 0.7, 0.3, 0.72], glass: [0.12, 0.16, 0.2], ground: 0.5 },
  }[kind];
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.customProgramCacheKey = () => 'bld';
  const u = { uWin: { value: new THREE.Vector2(...P.win) }, uFrac: { value: new THREE.Vector4(...P.frac) }, uGlass: { value: new THREE.Vector3(...P.glass) }, uGround: { value: P.ground } };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = winUniforms.uNight;
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBP; varying vec3 vBN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = (modelMatrix * vec4(position, 1.0)).xyz; vBN = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBP; varying vec3 vBN; uniform float uNight; uniform vec2 uWin; uniform vec4 uFrac; uniform vec3 uGlass; uniform float uGround;
        float bh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gWin; float gLit;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        gWin = 0.0; gLit = 0.0;
        if (abs(vBN.y) < 0.5) {
          float u = abs(vBN.x) > abs(vBN.z) ? vBP.z : vBP.x;
          vec2 cell = vec2(u / uWin.x, (vBP.y - 0.2) / uWin.y);
          vec2 f = fract(cell); vec2 id = floor(cell);
          float w = step(uFrac.x, f.x) * step(f.x, uFrac.y) * step(uFrac.z, f.y) * step(f.y, uFrac.w);
          w *= smoothstep(uGround - 0.4, uGround, vBP.y - 0.2 + uWin.y * f.y);
          // wall bands
          float band = step(f.y, 0.06) * 0.12;
          diffuseColor.rgb *= 1.0 - band;
          float lit = step(0.62, bh(id + 3.7)) * uNight;
          vec3 g = mix(uGlass, vec3(1.0, 0.82, 0.45), lit);
          diffuseColor.rgb = mix(diffuseColor.rgb, g, w);
          gWin = w; gLit = lit;
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.8, 0.45) * gWin * gLit * 0.9;');
  };
  return mat;
}

const TREE_MAT = (() => {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  m.customProgramCacheKey = () => 'treeSway';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = sceneryUniforms.time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float sh = max(0.0, position.y - 1.2);
        float ph = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.23;
        transformed.x += sin(uTime * 1.35 + ph) * 0.028 * sh;
        transformed.z += cos(uTime * 1.1 + ph * 1.3) * 0.02 * sh;
      #endif`);
  };
  return m;
})();

// ------------------------------------------------------------- tree geometry
function cone(b, r, h, y, col, seg = 7) { b.cyl(0.001, r, h, col, seg, 0, y + h / 2, 0); }
function blob(b, r, x, y, z, col, sy = 0.85) { b.sphere(r, col, x, y, z, 1, sy, 1, 6); }

const TREES = {
  pine: (b) => {
    b.cyl(0.14, 0.28, 3.0, 0x5a3f28, 6, 0, 1.5, 0);
    const g = [0x2f5a35, 0x2a5030, 0x346139, 0x2c5733, 0x3a6a3e];
    for (let i = 0; i < 5; i++) cone(b, 2.1 - i * 0.38, 2.6, 1.7 + i * 1.55, g[i], 7);
  },
  snowpine: (b) => {
    b.cyl(0.14, 0.28, 3.0, 0x4f3a27, 6, 0, 1.5, 0);
    for (let i = 0; i < 5; i++) { cone(b, 2.1 - i * 0.38, 2.6, 1.7 + i * 1.55, 0x2c4d38, 7); cone(b, 1.95 - i * 0.36, 1.2, 2.6 + i * 1.55, 0xeaf1f6, 7); }
  },
  oak: (b) => {
    b.cyl(0.2, 0.34, 3.0, 0x5c4129, 7, 0, 1.5, 0);
    b.rod(new THREE.Vector3(0, 2.4, 0), new THREE.Vector3(0.9, 3.6, 0.2), 0.09, 0x5c4129);
    b.rod(new THREE.Vector3(0, 2.6, 0), new THREE.Vector3(-0.8, 3.7, -0.3), 0.09, 0x5c4129);
    blob(b, 2.0, 0, 4.5, 0, 0x4e8a37); blob(b, 1.5, 1.3, 3.9, 0.3, 0x5a9a3f); blob(b, 1.5, -1.2, 4.1, -0.5, 0x447d33); blob(b, 1.3, 0.2, 5.5, 0.6, 0x62a444);
  },
  birch: (b) => {
    b.cyl(0.1, 0.17, 4.2, 0xdedbd2, 6, 0, 2.1, 0);
    b.cyl(0.11, 0.11, 0.05, 0x2b2b2b, 6, 0, 1.0, 0); b.cyl(0.11, 0.11, 0.05, 0x2b2b2b, 6, 0, 2.2, 0);
    blob(b, 1.3, 0, 5.0, 0, 0x8fb04a, 1.3); blob(b, 0.9, 0.5, 6.2, 0.2, 0x9cba52, 1.2);
  },
  palm: (b) => {
    for (let i = 0; i < 6; i++) { const t = i / 5; b.cyl(0.14 - i * 0.012, 0.16 - i * 0.012, 1.2, 0x8a6a45, 6, t * 0.8, 0.6 + i * 1.15, 0, 'y', 'solid', 0, 0, -0.12); }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.rod(new THREE.Vector3(0.9, 7.0, 0), new THREE.Vector3(0.9 + Math.cos(a) * 2.2, 6.2, Math.sin(a) * 2.2), 0.07, 0x3f8a3a);
      b.cyl(0.001, 0.38, 2.2, 0x4a9a42, 4, 0.9 + Math.cos(a) * 1.1, 6.6, Math.sin(a) * 1.1, 'y', 'solid', Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15);
    }
  },
  cactus: (b) => {
    const g = 0x4f7d3c;
    b.cyl(0.32, 0.36, 4.4, g, 8, 0, 2.2, 0); b.sphere(0.32, g, 0, 4.4, 0, 1, 0.8, 1, 6);
    b.cyl(0.2, 0.2, 1.0, g, 7, 0.8, 1.9, 0, 'x'); b.cyl(0.2, 0.2, 1.5, g, 7, 1.3, 2.5, 0); b.sphere(0.2, g, 1.3, 3.25, 0, 1, 0.8, 1, 6);
    b.cyl(0.18, 0.18, 0.8, g, 7, -0.65, 2.8, 0, 'x'); b.cyl(0.18, 0.18, 1.1, g, 7, -1.05, 3.3, 0); b.sphere(0.18, g, -1.05, 3.85, 0, 1, 0.8, 1, 6);
  },
  dead: (b) => {
    b.cyl(0.12, 0.28, 4.0, 0x4a3f36, 6, 0, 2.0, 0);
    b.rod(new THREE.Vector3(0, 2.6, 0), new THREE.Vector3(1.3, 4.0, 0.2), 0.07, 0x4a3f36);
    b.rod(new THREE.Vector3(0, 3.1, 0), new THREE.Vector3(-1.2, 4.5, -0.4), 0.06, 0x4a3f36);
    b.rod(new THREE.Vector3(0, 3.7, 0), new THREE.Vector3(0.3, 5.3, 0.9), 0.05, 0x4a3f36);
  },
  bush: (b) => { blob(b, 0.8, 0, 0.55, 0, 0x4a7a35, 0.8); blob(b, 0.6, 0.55, 0.4, 0.2, 0x58893d, 0.8); },
  shrub: (b) => { blob(b, 0.55, 0, 0.35, 0, 0x7a8a45, 0.7); blob(b, 0.4, 0.4, 0.28, 0.1, 0x8a9a52, 0.7); },
  stump: (b) => { b.cyl(0.4, 0.5, 0.7, 0x5a4330, 8, 0, 0.35, 0); b.cyl(0.38, 0.38, 0.02, 0xc9a672, 8, 0, 0.71, 0); },
};
const treeGeoCache = new Map();
function treeGeo(type) {
  let g = treeGeoCache.get(type);
  if (g) return g;
  const b = new Builder();
  TREES[type](b);
  const grp = b.build({ shadow: true });
  g = grp.children[0].geometry;
  treeGeoCache.set(type, g);
  return g;
}
const TREE_DIMS = { pine: [0.5, 9.5], snowpine: [0.5, 9.5], oak: [0.55, 6.5], birch: [0.3, 7.5], palm: [0.35, 8], cactus: [0.45, 4.8], dead: [0.4, 5.5], bush: [0, 0], shrub: [0, 0], stump: [0.5, 0.7] };

export class Scenery {
  constructor(scene, physics, hf, rng) {
    this.scene = scene; this.physics = physics; this.hf = hf; this.rng = rng || new Rand(3);
    this.group = new THREE.Group();
    this.group.name = 'scenery';
    scene.add(this.group);
    this.cells = new Map();
    this.matB = { office: buildingMaterial('office'), apt: buildingMaterial('apt'), ind: buildingMaterial('ind'), house: buildingMaterial('house') };
    this.trees = new Map();   // key `${type}|${cx}|${cz}` -> {type, list}
    this.treeCount = 0;
    this.animated = [];
    this.lights = [];
    this.items = [];
    this.treeColliders = true;
    this.markers = [];
  }

  _cell(x, z) {
    const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = { b: new Builder(), cx: Math.floor(x / CELL), cz: Math.floor(z / CELL) }));
    return c;
  }
  b(x, z) { return this._cell(x, z).b; }
  gh(x, z) { return this.hf.heightAt(x, z); }
  /** Min/max terrain height under a rotated rectangle. */
  _span(x, z, hw, hd, yaw) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let lo = 1e9, hi = -1e9;
    for (const [lx, lz] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd], [0, 0]]) {
      const h = this.gh(x + lx * c + lz * s, z - lx * s + lz * c);
      if (h < lo) lo = h; if (h > hi) hi = h;
    }
    return [lo, hi];
  }

  // ------------------------------------------------------------- buildings
  /** Box building with procedural windows. style: office|apt|ind|house */
  building(x, z, o = {}) {
    const w = o.w ?? 12, d = o.d ?? 12, h = o.h ?? 12, yaw = o.yaw ?? 0, style = o.style || 'apt';
    const [lo, hi] = this._span(x, z, w / 2, d / 2, yaw);
    const y0 = lo - 0.4, hgt = h + (hi - lo) + 0.4;
    const b = this.b(x, z);
    const col = o.color ?? 0xb8b1a6;
    b.box(w, hgt, d, col, x, y0 + hgt / 2, z, 0, yaw, 0, 'bld_' + style);
    // roof slab + parapet + rooftop gear
    b.box(w + 0.4, 0.3, d + 0.4, o.roof ?? 0x4a4a48, x, y0 + hgt + 0.15, z, 0, yaw, 0);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const rr = new Rand((x * 73 + z * 131) | 0);
    const n = style === 'ind' ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const lx = (rr.next() - 0.5) * w * 0.6, lz = (rr.next() - 0.5) * d * 0.6;
      b.box(1.8 + rr.next() * 2, 1.2 + rr.next(), 1.8 + rr.next() * 2, 0x777b7e, x + lx * c + lz * s, y0 + hgt + 0.9, z - lx * s + lz * c, 0, yaw, 0);
    }
    this.physics.addStaticBox(x, y0 + hgt / 2, z, w / 2, hgt / 2, d / 2, yaw);
    return { x, z, y0, h: hgt };
  }

  house(x, z, o = {}) {
    const w = o.w ?? 9, d = o.d ?? 7, h = o.h ?? 3.2, yaw = o.yaw ?? 0;
    const [lo, hi] = this._span(x, z, w / 2, d / 2, yaw);
    const y0 = lo - 0.3, hgt = h + (hi - lo) + 0.3;
    const b = this.b(x, z);
    const wall = o.color ?? 0xe6dcc8, roof = o.roof ?? 0x8a3b2d;
    b.box(w, hgt, d, wall, x, y0 + hgt / 2, z, 0, yaw, 0, 'bld_house');
    // gabled roof as a prism
    const shape = new THREE.Shape();
    shape.moveTo(-d / 2 - 0.5, 0); shape.lineTo(d / 2 + 0.5, 0); shape.lineTo(0, 2.4); shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: w + 1.0, bevelEnabled: false });
    g.translate(0, 0, -(w + 1.0) / 2);
    g.rotateY(Math.PI / 2);
    b.geo(g, roof, new THREE.Matrix4().compose(new THREE.Vector3(x, y0 + hgt, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1)));
    // chimney, door
    const c = Math.cos(yaw), s = Math.sin(yaw);
    b.box(0.7, 2.6, 0.7, 0x8a6a5a, x + (w * 0.25) * c, y0 + hgt + 1.3, z - (w * 0.25) * s, 0, yaw, 0);
    b.box(1.0, 2.0, 0.12, 0x5a3b2a, x + (d / 2 + 0.01) * s, y0 + 1.4, z + (d / 2 + 0.01) * c, 0, yaw, 0);
    this.physics.addStaticBox(x, y0 + (hgt + 2.4) / 2, z, w / 2, (hgt + 2.4) / 2, d / 2, yaw);
  }

  barn(x, z, o = {}) {
    const w = 14, d = 9, h = 4.5, yaw = o.yaw ?? 0;
    const [lo, hi] = this._span(x, z, w / 2, d / 2, yaw);
    const y0 = lo - 0.3, hgt = h + (hi - lo) + 0.3;
    const b = this.b(x, z);
    b.box(w, hgt, d, 0x9b2f26, x, y0 + hgt / 2, z, 0, yaw, 0, 'bld_ind');
    const shape = new THREE.Shape();
    shape.moveTo(-d / 2 - 0.3, 0); shape.lineTo(d / 2 + 0.3, 0); shape.lineTo(d / 2 - 0.9, 2.2); shape.lineTo(0, 3.6); shape.lineTo(-d / 2 + 0.9, 2.2); shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: w + 0.8, bevelEnabled: false });
    g.translate(0, 0, -(w + 0.8) / 2); g.rotateY(Math.PI / 2);
    b.geo(g, 0x5a5550, new THREE.Matrix4().compose(new THREE.Vector3(x, y0 + hgt, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1)));
    const c = Math.cos(yaw), s = Math.sin(yaw);
    b.box(3, 3.4, 0.2, 0xe9e2d0, x + (d / 2 + 0.05) * s, y0 + 1.7 + 0.4, z + (d / 2 + 0.05) * c, 0, yaw, 0);
    this.physics.addStaticBox(x, y0 + (hgt + 3) / 2, z, w / 2, (hgt + 3) / 2, d / 2, yaw);
  }

  silo(x, z, o = {}) {
    const r = o.r ?? 2.4, h = o.h ?? 14;
    const [lo, hi] = this._span(x, z, r, r, 0);
    const y0 = lo - 0.3;
    const b = this.b(x, z);
    b.cyl(r, r, h + (hi - lo), 0xc9ccd0, 14, x, y0 + (h + hi - lo) / 2, z);
    b.cyl(r * 1.02, r * 0.1, 2.0, 0x8a9096, 14, x, y0 + h + hi - lo + 1.0, z);
    for (let i = 1; i < 6; i++) b.cyl(r * 1.02, r * 1.02, 0.08, 0xa7abb0, 14, x, y0 + (i * h) / 6, z);
    this.physics.addStaticCapsule(x, y0, z, x, y0 + h, z, r);
  }

  /** Shipping container. level = stack height (0 ground). */
  container(x, z, yaw = 0, color = 0x2f6fa3, level = 0, o = {}) {
    const L = o.len ?? 6.0, W = 2.44, H = 2.6;
    const y0 = (level === 0 ? this._span(x, z, L / 2, W / 2, yaw)[1] : o.y0) ?? this.gh(x, z);
    const yc = y0 + H / 2 + level * H;
    const b = this.b(x, z);
    b.box(L, H, W, color, x, yc, z, 0, yaw, 0);
    // corrugation ribs on both long sides
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const rib = new THREE.Color(color).multiplyScalar(0.78);
    for (let k = 0; k < 10; k++) {
      const t = -L / 2 + 0.3 + (k * (L - 0.6)) / 9;
      for (const lat of [-(W / 2 + 0.015), W / 2 + 0.015]) b.box(0.12, H - 0.28, 0.035, rib, x + t * c + lat * s, yc, z - t * s + lat * c, 0, yaw, 0);
    }
    b.box(0.1, H - 0.1, W - 0.1, 0x22262a, x + (L / 2) * c, yc, z - (L / 2) * s, 0, yaw, 0);
    b.box(0.12, H - 0.5, 0.05, 0x888888, x + (L / 2 + 0.03) * c, yc, z - (L / 2 + 0.03) * s - 0.0, 0, yaw, 0);
    this.physics.addStaticBox(x, yc, z, L / 2, H / 2, W / 2, yaw);
    return y0 + (level + 1) * H;
  }

  /** Site cabin (portable office). */
  cabin(x, z, yaw = 0, color = 0xd9dde0) {
    const L = 6.0, W = 2.6, H = 2.7;
    const [lo, hi] = this._span(x, z, L / 2, W / 2, yaw);
    const y0 = hi;
    const b = this.b(x, z);
    b.box(L, 0.4, W, 0x3a3d40, x, y0 + 0.2, z, 0, yaw, 0);
    b.box(L, H - 0.4, W, color, x, y0 + 0.4 + (H - 0.4) / 2, z, 0, yaw, 0, 'bld_house');
    b.box(L + 0.2, 0.15, W + 0.2, 0x7a7d80, x, y0 + H + 0.07, z, 0, yaw, 0);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    b.box(1.0, 2.0, 0.1, 0x4a4f55, x + (L / 2 - 1) * c + (W / 2 + 0.05) * s, y0 + 1.4, z - (L / 2 - 1) * s + (W / 2 + 0.05) * c, 0, yaw, 0);
    this.physics.addStaticBox(x, y0 + H / 2, z, L / 2, H / 2, W / 2, yaw);
    // legs
    b.box(L, 0.4 + (hi - lo), 0.3, 0x2a2c2e, x, lo + (0.4 + hi - lo) / 2 - 0.2, z, 0, yaw, 0);
  }

  /** Fence line between two points. style: chain | hoard | wire | wood */
  fence(x0, z0, x1, z1, style = 'chain', o = {}) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 3));
    const H = style === 'hoard' ? 2.4 : style === 'wire' ? 1.2 : style === 'wood' ? 1.3 : 2.0;
    const col = o.color ?? (style === 'hoard' ? 0x2e6f8e : style === 'wood' ? 0x8b6b45 : 0x9aa0a6);
    for (let i = 0; i < n; i++) {
      const ax = x0 + ((x1 - x0) * i) / n, az = z0 + ((z1 - z0) * i) / n;
      const bx = x0 + ((x1 - x0) * (i + 1)) / n, bz = z0 + ((z1 - z0) * (i + 1)) / n;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const yaw = Math.atan2(-(bz - az), bx - ax);
      const sl = Math.hypot(bx - ax, bz - az);
      const ga = this.gh(ax, az), gb = this.gh(bx, bz), gm = (ga + gb) / 2;
      const b = this.b(mx, mz);
      const tilt = Math.atan2(gb - ga, sl);
      // posts
      b.box(0.1, H + 0.3, 0.1, style === 'wood' ? 0x6b4f33 : 0x555a5f, ax, ga + H / 2 - 0.1, az);
      if (style === 'hoard') {
        b.box(sl, H, 0.08, col, mx, gm + H / 2, mz, 0, yaw, 0);
        b.box(sl, 0.12, 0.14, 0xf2f2f2, mx, gm + H, mz, 0, yaw, 0);
        this.physics.addStaticBox(mx, gm + H / 2, mz, sl / 2, H / 2, 0.15, yaw);
      } else if (style === 'chain') {
        b.box(sl, H - 0.4, 0.015, 0x8a9096, mx, gm + H / 2, mz, 0, yaw, 0, 'glass');
        b.box(sl, 0.05, 0.06, 0x777c82, mx, gm + H - 0.1, mz, 0, yaw, 0); b.box(sl, 0.05, 0.06, 0x777c82, mx, gm + 0.2, mz, 0, yaw, 0);
        this.physics.addStaticBox(mx, gm + H / 2, mz, sl / 2, H / 2, 0.08, yaw);
      } else if (style === 'wire') {
        for (const y of [0.35, 0.7, 1.05]) b.box(sl, 0.02, 0.02, 0x666a6e, mx, gm + y, mz, 0, yaw, 0);
      } else {
        for (const y of [0.35, 0.8]) b.box(sl, 0.12, 0.05, col, mx, gm + y, mz, 0, yaw, 0);
        this.physics.addStaticBox(mx, gm + H / 2, mz, sl / 2, H / 2, 0.1, yaw);
      }
    }
    this.b(x1, z1).box(0.1, H + 0.3, 0.1, 0x555a5f, x1, this.gh(x1, z1) + H / 2 - 0.1, z1);
  }

  /** Row of jersey barriers (visual statics). */
  barrierLine(x0, z0, x1, z1, color = 0xb9b7b0) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 1.3));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      const yaw = Math.atan2(-(z1 - z0), x1 - x0);
      const y = this.gh(x, z);
      const b = this.b(x, z);
      b.beam([[-0.3, 0], [0.3, 0], [0.3, 0.12], [0.14, 0.4], [0.1, 0.8], [-0.1, 0.8], [-0.14, 0.4], [-0.3, 0.12]], len / n * 0.98, color, x, y, z, 'solid', yaw);
      this.physics.addStaticBox(x, y + 0.4, z, len / n / 2, 0.4, 0.3, yaw);
    }
  }

  lamp(x, z, o = {}) {
    const h = o.h ?? 8, y = this.gh(x, z);
    const b = this.b(x, z);
    b.cyl(0.08, 0.13, h, 0x5a5f65, 7, x, y + h / 2, z);
    const a = o.yaw ?? 0;
    b.box(1.4, 0.12, 0.3, 0x4a4f55, x + Math.cos(a) * 0.6, y + h, z - Math.sin(a) * 0.6, 0, a, 0);
    b.box(0.5, 0.1, 0.25, 0xfff0c0, x + Math.cos(a) * 1.2, y + h - 0.08, z - Math.sin(a) * 1.2, 0, a, 0, 'emissive');
    this.physics.addStaticCapsule(x, y, z, x, y + h, z, 0.15);
  }

  sign(x, z, text = 'DANGER', yaw = 0, color = 0xf2b705) {
    const y = this.gh(x, z);
    const b = this.b(x, z);
    b.cyl(0.04, 0.04, 2.2, 0x666a70, 6, x, y + 1.1, z);
    b.box(0.9, 0.7, 0.05, color, x, y + 2.0, z, 0, yaw, 0);
    b.box(0.7, 0.08, 0.06, 0x111111, x, y + 2.0, z, 0, yaw, 0);
  }

  /** Stack of building material (pallet with bricks / bags) - visual static. */
  stack(x, z, yaw = 0, kind = 'brick') {
    const y = this.gh(x, z);
    const b = this.b(x, z);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    b.box(1.3, 0.14, 1.1, 0x9a7a4e, x, y + 0.07, z, 0, yaw, 0);
    if (kind === 'brick') b.box(1.2, 0.9, 1.0, 0xa8503a, x, y + 0.6, z, 0, yaw, 0);
    else if (kind === 'block') b.box(1.2, 0.9, 1.0, 0x9d9d98, x, y + 0.6, z, 0, yaw, 0);
    else b.box(1.2, 0.8, 1.0, 0xdad7ce, x, y + 0.55, z, 0, yaw, 0);
    this.physics.addStaticBox(x, y + 0.5, z, 0.65, 0.5, 0.55, yaw);
  }

  /** Tower crane (mast static, jib animated). */
  crane(x, z, o = {}) {
    const H = o.h ?? 42, y = this.gh(x, z) - 0.3;
    const b = this.b(x, z);
    const col = 0xf2b705, dark = 0x2a2c2e;
    b.box(7, 0.8, 7, 0x8a8d90, x, y + 0.4, z);                    // base
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(0.18, H, 0.18, col, x + dx * 0.85, y + H / 2, z + dz * 0.85);
    for (let i = 0; i < H / 3; i++) {
      const yy = y + 1.5 + i * 3;
      for (const [ax, az, bx, bz] of [[-0.85, -0.85, 0.85, -0.85], [0.85, -0.85, 0.85, 0.85], [0.85, 0.85, -0.85, 0.85], [-0.85, 0.85, -0.85, -0.85]]) {
        b.rod(new THREE.Vector3(x + ax, yy, z + az), new THREE.Vector3(x + bx, yy + 3, z + bz), 0.045, col);
      }
    }
    this.physics.addStaticBox(x, y + H / 2, z, 1.2, H / 2, 1.2, 0);
    // animated top
    const top = new THREE.Group();
    const tb = new Builder();
    tb.box(2.2, 1.0, 2.2, dark, 0, 0.5, 0);
    tb.box(1.6, 1.6, 1.6, 0xe9e9e9, 0.6, 2.0, 1.4);
    tb.box(1.3, 0.7, 0.05, 0x7fb4c9, 0.6, 2.2, 2.25, 0, 0, 0, 'glass');
    tb.box(0.8, 5, 0.8, col, 0, 3.5, 0); // A-frame
    const jibL = 36, cjL = 14;
    for (const sz of [-0.9, 0.9]) tb.box(jibL, 0.12, 0.12, col, jibL / 2 - 4, 1.4, sz * 0.0 + 0);
    tb.box(jibL, 0.12, 0.12, col, jibL / 2 - 4, 1.4, 0.75); tb.box(jibL, 0.12, 0.12, col, jibL / 2 - 4, 1.4, -0.75);
    tb.box(jibL, 0.1, 0.1, col, jibL / 2 - 4, 2.5, 0);
    for (let i = 0; i < jibL / 2.5; i++) { tb.rod(new THREE.Vector3(-4 + i * 2.5, 1.4, 0.7), new THREE.Vector3(-4 + (i + 1) * 2.5, 2.5, 0), 0.04, col); tb.rod(new THREE.Vector3(-4 + i * 2.5, 1.4, -0.7), new THREE.Vector3(-4 + (i + 1) * 2.5, 2.5, 0), 0.04, col); }
    tb.box(cjL, 0.12, 0.12, col, -cjL / 2 - 1, 1.4, 0.7); tb.box(cjL, 0.12, 0.12, col, -cjL / 2 - 1, 1.4, -0.7);
    tb.box(2.4, 1.6, 1.6, 0x55595d, -cjL + 1.0, 0.9, 0);
    tb.rod(new THREE.Vector3(0, 8.0, 0), new THREE.Vector3(jibL - 8, 1.6, 0), 0.03, dark);
    tb.rod(new THREE.Vector3(0, 8.0, 0), new THREE.Vector3(-cjL + 1, 1.6, 0), 0.03, dark);
    top.add(tb.build());
    top.position.set(x, y + H, z);
    // trolley + cable + hook
    const trolley = new THREE.Group();
    const trb = new Builder();
    trb.box(1.2, 0.5, 1.6, dark, 0, 1.2, 0);
    trolley.add(trb.build());
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 4).translate(0, -0.5, 0), new THREE.MeshLambertMaterial({ color: 0x222222 }));
    cable.position.y = 1.0;
    const hook = new THREE.Group();
    const hb = new Builder();
    hb.box(0.5, 0.4, 0.4, 0xd9a400, 0, 0, 0); hb.cyl(0.04, 0.04, 0.5, 0x222222, 6, 0, -0.4, 0);
    hook.add(hb.build());
    trolley.add(cable, hook);
    trolley.position.set(10, 0, 0);
    top.add(trolley);
    this.group.add(top);
    const st = { top, trolley, cable, hook, t: this.rng.next() * 10, H };
    this.animated.push((dt, time) => {
      st.t += dt;
      top.rotation.y = Math.sin(st.t * 0.07) * 1.8 + 0.5;
      trolley.position.x = 18 + Math.sin(st.t * 0.11 + 1) * 10;
      const drop = 8 + (Math.sin(st.t * 0.19) * 0.5 + 0.5) * Math.min(26, H - 6);
      cable.scale.y = drop; hook.position.y = 1.0 - drop;
    });
    this.markers.push({ type: 'crane', x, z });
  }

  windTurbine(x, z, o = {}) {
    const H = o.h ?? 55, y = this.gh(x, z);
    const b = this.b(x, z);
    b.cyl(1.4, 2.4, H, 0xe9ecef, 12, x, y + H / 2, z);
    const rotor = new THREE.Group();
    const nb = new Builder();
    nb.box(2.6, 2.6, 6, 0xdfe3e6, 0, 0, 0);
    nb.sphere(1.4, 0xdfe3e6, 0, 0, -3.5, 1, 1, 1.2, 8);
    rotor.add(nb.build());
    const blades = new THREE.Group();
    const bb = new Builder();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      bb.box(0.9, 30, 0.2, 0xf2f4f5, Math.sin(a) * 15, Math.cos(a) * 15, 0, 0, 0, -a);
    }
    blades.add(bb.build());
    blades.position.z = -4.4;
    rotor.add(blades);
    rotor.position.set(x, y + H + 1, z);
    rotor.rotation.y = hash01((x * 3) | 0, (z * 3) | 0, 5) * 6.28;
    this.group.add(rotor);
    this.physics.addStaticCapsule(x, y, z, x, y + H, z, 1.6);
    const spd = 0.5 + hash01((x * 10) | 0, (z * 10) | 0, 3) * 0.4;
    this.animated.push((dt) => { blades.rotation.z += dt * spd; });
  }

  // ------------------------------------------------------------------ trees
  tree(type, x, z, scale = 1, o = {}) {
    const key = `${type}|${Math.floor(x / CELL)}|${Math.floor(z / CELL)}`;
    let g = this.trees.get(key);
    if (!g) this.trees.set(key, (g = { type, list: [], cx: Math.floor(x / CELL), cz: Math.floor(z / CELL) }));
    const y = this.hf.heightAt(x, z);
    g.list.push([x, y - 0.1, z, o.yaw ?? this.rng.next() * 6.28, scale * (0.85 + this.rng.next() * 0.3), this.rng.next()]);
    this.treeCount++;
    const dim = TREE_DIMS[type];
    if (this.treeColliders && dim && dim[0] > 0) this.physics.addStaticCapsule(x, y, z, x, y + dim[1] * scale * 0.6, z, dim[0] * scale * (type === 'pine' || type === 'snowpine' ? 0.5 : 0.6));
  }

  // --------------------------------------------------------------- finalize
  finalize(tint = null) {
    const mats = { bld_office: this.matB.office, bld_apt: this.matB.apt, bld_ind: this.matB.ind, bld_house: this.matB.house };
    for (const c of this.cells.values()) {
      const g = c.b.build({ materials: mats });
      g.userData.cell = c;
      g.traverse((o) => { if (o.isMesh) o.matrixAutoUpdate = false; });
      this.group.add(g);
      c.mesh = g;
    }
    this.cells.clear();
    // trees: one instanced mesh per (type, cell)
    const col = new THREE.Color();
    for (const g of this.trees.values()) {
      const geo = treeGeo(g.type);
      const n = g.list.length;
      const mesh = new THREE.InstancedMesh(geo, TREE_MAT, n);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), e = new THREE.Euler();
      let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9, miny = 1e9, maxy = -1e9;
      g.list.forEach((t, i) => {
        e.set(0, t[3], 0); q.setFromEuler(e); p.set(t[0], t[1], t[2]); s.set(t[4], t[4] * (0.9 + t[5] * 0.25), t[4]);
        m.compose(p, q, s); mesh.setMatrixAt(i, m);
        const v = 0.82 + t[5] * 0.36;
        col.setRGB(v * (tint ? tint[0] : 1), v * (tint ? tint[1] : 1), v * (tint ? tint[2] : 1));
        mesh.setColorAt(i, col);
        minx = Math.min(minx, t[0]); maxx = Math.max(maxx, t[0]); minz = Math.min(minz, t[2]); maxz = Math.max(maxz, t[2]); miny = Math.min(miny, t[1]); maxy = Math.max(maxy, t[1]);
      });
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3((minx + maxx) / 2, (miny + maxy) / 2 + 5, (minz + maxz) / 2), Math.hypot(maxx - minx, maxz - minz) / 2 + 14);
      this.group.add(mesh);
      g.mesh = mesh;
    }
  }

  /** Hide static cells and tree groups beyond maxDist of the camera. */
  cull(cam, maxDist) {
    const lim = maxDist + CELL;
    for (const g of this.trees.values()) {
      if (!g.mesh) continue;
      const cx = (g.cx + 0.5) * CELL, cz = (g.cz + 0.5) * CELL;
      g.mesh.visible = Math.hypot(cx - cam.x, cz - cam.z) < lim;
    }
  }

  update(dt, time, night) {
    sceneryUniforms.time.value = time;
    sceneryUniforms.night.value = night;
    for (const a of this.animated) a(dt, time);
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !treeGeoCache.has(o.geometry)) o.geometry.dispose(); });
  }
}
