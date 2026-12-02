// Particle systems: soft dust/smoke points, additive sparks, and instanced physical debris (soil clods + rock chips).
import * as THREE from 'three';
import { clamp, hash01 } from './util.js';

const POINT_VS = `
attribute vec3 aColor; attribute float aAlpha; attribute float aSize;
varying vec3 vColor; varying float vAlpha;
uniform float uScale;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(0.1, -mv.z), 0.0, 220.0);
  vColor = aColor; vAlpha = aAlpha;
}`;
const POINT_FS = `
varying vec3 vColor; varying float vAlpha;
uniform vec3 uTint; uniform float uSoft;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  float a = 1.0 - r2;
  if (a <= 0.0) discard;
  a = pow(a, uSoft) * vAlpha;
  gl_FragColor = vec4(vColor * uTint, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class PointSystem {
  constructor(capacity = 800, opts = {}) {
    this.cap = capacity;
    this.n = 0;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.alpha = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.grow = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.grav = new Float32Array(capacity);
    this.a0 = new Float32Array(capacity);
    const g = new THREE.BufferGeometry();
    this.gPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.gCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.gAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    this.gSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.gPos);
    g.setAttribute('aColor', this.gCol);
    g.setAttribute('aAlpha', this.gAlpha);
    g.setAttribute('aSize', this.gSize);
    g.setDrawRange(0, 0);
    this.uniforms = { uScale: { value: 600 }, uTint: { value: new THREE.Color(1, 1, 1) }, uSoft: { value: opts.soft ?? 1.5 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: POINT_VS, fragmentShader: POINT_FS,
      transparent: true, depthWrite: false, blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = opts.additive ? 11 : 10;
    this._c = new THREE.Color();
  }
  setScale(h, fov) { this.uniforms.uScale.value = h / (2 * Math.tan((fov * Math.PI) / 360)); }
  setTint(r, g, b) { this.uniforms.uTint.value.setRGB(r, g, b); }
  /** colour: THREE.Color-like linear rgb or hex */
  spawn(x, y, z, vx, vy, vz, life, size, grow, color, alpha = 0.6, drag = 1.5, grav = 0) {
    let i;
    if (this.n < this.cap) i = this.n++;
    else i = (Math.random() * this.cap) | 0; // overwrite random when full
    const p3 = i * 3;
    this.pos[p3] = x; this.pos[p3 + 1] = y; this.pos[p3 + 2] = z;
    this.vel[p3] = vx; this.vel[p3 + 1] = vy; this.vel[p3 + 2] = vz;
    const c = typeof color === 'number' ? this._c.setHex(color) : color;
    this.col[p3] = c.r; this.col[p3 + 1] = c.g; this.col[p3 + 2] = c.b;
    this.life[i] = life; this.maxLife[i] = life;
    this.size[i] = size; this.grow[i] = grow; this.alpha[i] = alpha; this.a0[i] = alpha;
    this.drag[i] = drag; this.grav[i] = grav;
    return i;
  }
  update(dt, heightAt) {
    let n = this.n;
    for (let i = 0; i < n; ) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // swap-remove
        n--;
        if (i !== n) this._copy(n, i);
        continue;
      }
      const p3 = i * 3;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[p3] *= k; this.vel[p3 + 1] = this.vel[p3 + 1] * k - this.grav[i] * dt; this.vel[p3 + 2] *= k;
      this.pos[p3] += this.vel[p3] * dt; this.pos[p3 + 1] += this.vel[p3 + 1] * dt; this.pos[p3 + 2] += this.vel[p3 + 2] * dt;
      if (heightAt && this.grav[i] > 0) {
        const h = heightAt(this.pos[p3], this.pos[p3 + 2]);
        if (this.pos[p3 + 1] < h) { this.pos[p3 + 1] = h; this.vel[p3 + 1] *= -0.3; this.vel[p3] *= 0.6; this.vel[p3 + 2] *= 0.6; }
      }
      const t = 1 - this.life[i] / this.maxLife[i];
      this.size[i] += this.grow[i] * dt;
      this.alpha[i] = this.a0[i] * (t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88) ;
      i++;
    }
    this.n = n;
    this.points.geometry.setDrawRange(0, n);
    this.gPos.needsUpdate = this.gCol.needsUpdate = this.gAlpha.needsUpdate = this.gSize.needsUpdate = true;
  }
  _copy(a, b) {
    const a3 = a * 3, b3 = b * 3;
    for (let k = 0; k < 3; k++) { this.pos[b3 + k] = this.pos[a3 + k]; this.vel[b3 + k] = this.vel[a3 + k]; this.col[b3 + k] = this.col[a3 + k]; }
    this.life[b] = this.life[a]; this.maxLife[b] = this.maxLife[a]; this.size[b] = this.size[a]; this.grow[b] = this.grow[a];
    this.alpha[b] = this.alpha[a]; this.a0[b] = this.a0[a]; this.drag[b] = this.drag[a]; this.grav[b] = this.grav[a];
  }
  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); }
}

const clodGeo = new THREE.IcosahedronGeometry(1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

/** Instanced physical debris. type 0 = soil clod (deposits volume on landing), 1 = rock chip (bounces then fades). */
export class DebrisSystem {
  constructor(capacity = 700) {
    this.cap = capacity;
    this.n = 0;
    this.px = new Float32Array(capacity); this.py = new Float32Array(capacity); this.pz = new Float32Array(capacity);
    this.vx = new Float32Array(capacity); this.vy = new Float32Array(capacity); this.vz = new Float32Array(capacity);
    this.rx = new Float32Array(capacity); this.ry = new Float32Array(capacity); this.rz = new Float32Array(capacity);
    this.wx = new Float32Array(capacity); this.wy = new Float32Array(capacity); this.wz = new Float32Array(capacity);
    this.rad = new Float32Array(capacity);
    this.vol = new Float32Array(capacity);
    this.mat = new Uint8Array(capacity);
    this.type = new Uint8Array(capacity);
    this.prot = new Uint8Array(capacity);
    this.life = new Float32Array(capacity);
    this.bounces = new Uint8Array(capacity);
    this.colors = new Float32Array(capacity * 3);
    this.mesh = new THREE.InstancedMesh(clodGeo, new THREE.MeshLambertMaterial({ flatShading: true }), capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.hooks = { heightAt: null, onLand: null, absorb: null, onChipHit: null };
    this.palette = null; // material colour lookup (linear rgb floats)
    this.landed = 0;
  }
  setPalette(arr) { this.palette = arr; }
  /** Spawn a soil clod carrying `vol` m3 of material `mat`. */
  spawnSoil(x, y, z, vx, vy, vz, vol, mat, shade = 1, protect = 0) {
    const i = this._spawn(0, x, y, z, vx, vy, vz, vol, mat, Math.cbrt(vol * 0.75 / 3.14159) * 1.35 + 0.02, 8, shade);
    this.prot[i] = protect ? 1 : 0;
    return i;
  }
  spawnChip(x, y, z, vx, vy, vz, mat, r = 0.05, life = 5, shade = 1) {
    return this._spawn(1, x, y, z, vx, vy, vz, 0, mat, r, life, shade);
  }
  _spawn(type, x, y, z, vx, vy, vz, vol, mat, rad, life, shade) {
    let i;
    if (this.n < this.cap) i = this.n++;
    else { i = (Math.random() * this.cap) | 0; if (this.type[i] === 0 && this.vol[i] > 0) this._land(i, true); }
    this.px[i] = x; this.py[i] = y; this.pz[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.rx[i] = Math.random() * 6.28; this.ry[i] = Math.random() * 6.28; this.rz[i] = Math.random() * 6.28;
    this.wx[i] = (Math.random() - 0.5) * 10; this.wy[i] = (Math.random() - 0.5) * 10; this.wz[i] = (Math.random() - 0.5) * 10;
    this.rad[i] = rad; this.vol[i] = vol; this.mat[i] = mat; this.type[i] = type; this.life[i] = life; this.bounces[i] = 0; this.prot[i] = 0;
    const pal = this.palette;
    const j = i * 3;
    const v = shade * (0.85 + Math.random() * 0.3);
    if (pal) { this.colors[j] = pal[mat * 3] * v; this.colors[j + 1] = pal[mat * 3 + 1] * v; this.colors[j + 2] = pal[mat * 3 + 2] * v; }
    else { this.colors[j] = 0.3 * v; this.colors[j + 1] = 0.2 * v; this.colors[j + 2] = 0.12 * v; }
    return i;
  }
  _land(i, forced) {
    if (this.vol[i] > 0 && this.hooks.onLand) this.hooks.onLand(this.px[i], this.pz[i], this.vol[i], this.mat[i], forced, this.prot[i]);
    this.landed++;
  }
  _remove(i) {
    const n = --this.n;
    if (i === n) return;
    for (const k of ['px', 'py', 'pz', 'vx', 'vy', 'vz', 'rx', 'ry', 'rz', 'wx', 'wy', 'wz', 'rad', 'vol', 'mat', 'type', 'life', 'bounces', 'prot']) this[k][i] = this[k][n];
    for (let k = 0; k < 3; k++) this.colors[i * 3 + k] = this.colors[n * 3 + k];
  }
  update(dt, gravity = 9.81) {
    const h = this.hooks;
    for (let i = 0; i < this.n; ) {
      const type = this.type[i];
      this.vy[i] -= gravity * dt;
      this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt;
      this.rx[i] += this.wx[i] * dt; this.ry[i] += this.wy[i] * dt; this.rz[i] += this.wz[i] * dt;
      this.life[i] -= dt;
      let remove = this.life[i] <= 0;
      if (!remove && type === 0 && h.absorb && h.absorb(this.px[i], this.py[i], this.pz[i], this.vol[i], this.mat[i])) { remove = true; this.landed++; }
      if (!remove) {
        const ground = h.heightAt(this.px[i], this.pz[i]);
        if (this.py[i] - this.rad[i] * 0.5 <= ground) {
          if (type === 0) { this.py[i] = ground; this._land(i, false); remove = true; }
          else {
            this.py[i] = ground + this.rad[i] * 0.5;
            if (this.vy[i] < -0.5 && h.onChipHit && this.bounces[i] < 2) h.onChipHit(this.px[i], this.py[i], this.pz[i], -this.vy[i], this.mat[i]);
            this.vy[i] *= -0.35; this.vx[i] *= 0.6; this.vz[i] *= 0.6;
            this.wx[i] *= 0.5; this.wy[i] *= 0.5; this.wz[i] *= 0.5;
            this.bounces[i]++;
            if (Math.abs(this.vy[i]) < 0.4) { this.vy[i] = 0; this.vx[i] *= 0.8; this.vz[i] *= 0.8; if (this.life[i] > 2.5) this.life[i] = 2.5; }
          }
        }
      }
      if (remove) { this._remove(i); continue; }
      i++;
    }
    // write instances
    const n = this.n;
    this.mesh.count = n;
    const ic = this.mesh.instanceColor.array;
    for (let i = 0; i < n; i++) {
      _e.set(this.rx[i], this.ry[i], this.rz[i]);
      _q.setFromEuler(_e);
      let r = this.rad[i];
      if (this.type[i] === 1 && this.life[i] < 1) r *= Math.max(0.01, this.life[i]);
      _p.set(this.px[i], this.py[i], this.pz[i]);
      _s.set(r, r * 0.85, r * 1.1);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(i, _m);
      ic[i * 3] = this.colors[i * 3]; ic[i * 3 + 1] = this.colors[i * 3 + 1]; ic[i * 3 + 2] = this.colors[i * 3 + 2];
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
  clear() { this.n = 0; this.mesh.count = 0; }
}
