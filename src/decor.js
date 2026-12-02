// Ground decoration: per-chunk instanced pebbles and grass tufts that react to digging (re-evaluated on terrain change).
import * as THREE from 'three';
import { MAT, MATS } from './terrain-data.js';
import { hash01, clamp } from './util.js';
import { rockGeometry } from './gfx.js';

const _q = new THREE.Quaternion();

function tuftGeometry() {
  // three crossed blades, vertex colours dark at the base -> light at the tip
  const pos = [], col = [], nor = [];
  const blades = 5;
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + b * 0.37;
    const h = 0.9 + ((b * 37) % 5) * 0.08;
    const w = 0.07 + (b % 2) * 0.02;
    const lean = 0.18 + (b % 3) * 0.06;
    const ca = Math.cos(a), sa = Math.sin(a);
    const bx = ca * 0.05, bz = sa * 0.05;
    const tx = bx + ca * lean, tz = bz + sa * lean;
    // triangle: base-left, base-right, tip
    const px = -sa * w, pz = ca * w;
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, tx, h, tz);
    col.push(0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 1.1, 1.1, 1.1);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

class ChunkPool {
  constructor(geo, mat, max, count) {
    this.items = [];
    for (let i = 0; i < count; i++) {
      const m = new THREE.InstancedMesh(geo, mat, max);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.visible = false;
      m.frustumCulled = true;
      m.boundingSphere = new THREE.Sphere();
      m.userData = { k: -1, ver: -1 };
      this.items.push(m);
    }
    this.byChunk = new Map();
  }
}

export class Decor {
  /**
   * @param {Heightfield} hf
   * @param {THREE.Scene} scene
   * @param {object} q quality {pebbleRadius, grassRadius, density}
   */
  constructor(hf, scene, q, style = {}) {
    this.hf = hf;
    this.scene = scene;
    this.q = Object.assign({ pebbleRadius: 26, grassRadius: 42, density: 1 }, q);
    this.style = Object.assign({ stones: [0x8a857c, 0x6f6a63, 0x9a9187, 0x7b6d5d], grass: [0x5e8f3a, 0x77a143, 0x4f7f33], grassDensity: 3.2, pebbleScale: 1 }, style);
    this.time = { value: 0 };
    this.CS = hf.chunk;
    this.nc = hf.nChunks;
    const sc = new THREE.Color();
    this.stoneC = this.style.stones.map((h) => sc.clone().setHex(h));
    this.grassC = this.style.grass.map((h) => sc.clone().setHex(h));
    // geometries / materials
    this.pebbleGeo = rockGeometry(11, 0, 0.3, 0.7);
    this.pebbleMat = new THREE.MeshLambertMaterial({ flatShading: true });
    this.grassGeo = tuftGeometry();
    this.grassMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.grassMat.customProgramCacheKey = () => 'grassSway';
    this.grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float sw = sin(uTime * 1.9 + instanceMatrix[3].x * 0.63 + instanceMatrix[3].z * 0.47) + 0.5 * sin(uTime * 3.1 + instanceMatrix[3].z * 1.3);
          transformed.x += sw * 0.07 * position.y;
          transformed.z += cos(uTime * 1.6 + instanceMatrix[3].x * 0.5) * 0.05 * position.y;
        #endif`);
    };
    const maxPebbles = 700, maxGrass = 1800;
    this.maxPebbles = maxPebbles; this.maxGrass = maxGrass;
    this.pebPool = new ChunkPool(this.pebbleGeo, this.pebbleMat, maxPebbles, 22);
    this.grassPool = new ChunkPool(this.grassGeo, this.grassMat, maxGrass, 28);
    for (const m of this.pebPool.items) { m.receiveShadow = true; scene.add(m); }
    for (const m of this.grassPool.items) { scene.add(m); }
    this.built = 0;
    this.enabled = true;
    // random rotations table
    this.rot = [];
    for (let i = 0; i < 64; i++) { const e = new THREE.Euler(hash01(i, 1, 9) * 6.28, hash01(i, 2, 9) * 6.28, hash01(i, 3, 9) * 6.28); this.rot.push(new THREE.Quaternion().setFromEuler(e)); }
    this.lastCam = new THREE.Vector3(1e9, 0, 1e9);
    this.acc = 0;
  }

  setQuality(q) { Object.assign(this.q, q); this.acc = 1; }

  _setM(arr, o, x, y, z, qx, qy, qz, qw, sx, sy, sz) {
    const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
    const xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2, wx = qw * x2, wy = qw * y2, wz = qw * z2;
    arr[o] = (1 - (yy + zz)) * sx; arr[o + 1] = (xy + wz) * sx; arr[o + 2] = (xz - wy) * sx; arr[o + 3] = 0;
    arr[o + 4] = (xy - wz) * sy; arr[o + 5] = (1 - (xx + zz)) * sy; arr[o + 6] = (yz + wx) * sy; arr[o + 7] = 0;
    arr[o + 8] = (xz + wy) * sz; arr[o + 9] = (yz - wx) * sz; arr[o + 10] = (1 - (xx + yy)) * sz; arr[o + 11] = 0;
    arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
  }

  _buildChunk(k, pebMesh, grassMesh, doGrass) {
    const hf = this.hf, CS = this.CS, W = hf.W, cell = hf.cell;
    const cx = k % this.nc, cz = (k / this.nc) | 0;
    const i0 = cx * CS, j0 = cz * CS;
    const dens = this.q.density;
    const pArr = pebMesh.instanceMatrix.array, pCol = pebMesh.instanceColor.array;
    const gArr = grassMesh ? grassMesh.instanceMatrix.array : null, gCol = grassMesh ? grassMesh.instanceColor.array : null;
    let np = 0, ng = 0;
    const area = cell * cell;
    const sty = this.style;
    const gDen = sty.grassDensity * dens;
    const stones = this.stoneC, gc = this.grassC;
    for (let cj = 0; cj < CS; cj++) {
      for (let ci = 0; ci < CS; ci++) {
        const gi = i0 + ci, gj = j0 + cj;
        const idx = gj * W + gi;
        const m = hf.surfaceMatIdx(idx);
        const dh = hf.h[idx] - hf.h0[idx];
        const disturbed = (dh > 0.04 || dh < -0.04 || hf.rut[idx] > 30) ? 1 : 0;
        const md = MATS[m];
        const wx0 = hf.minX + gi * cell, wz0 = hf.minZ + gj * cell;
        // ---- pebbles
        if (np < this.maxPebbles - 4) {
          let exp = md.pebbles * sty.pebbleScale * 1.6 * dens * area * (disturbed ? 1.25 : 1);
          if (hf.rut[idx] > 80) exp *= 0.4;
          const r = hash01(gi, gj, 17 + disturbed * 31 + m * 7);
          let n = Math.floor(exp + r);
          if (n > 4) n = 4;
          for (let t = 0; t < n && np < this.maxPebbles; t++) {
            const h1 = hash01(gi * 7 + t, gj, 41 + m), h2 = hash01(gi, gj * 5 + t, 43 + m), h3 = hash01(gi + t * 3, gj + t, 47 + m), h4 = hash01(gi - t, gj + 9, 53);
            const px = wx0 + h1 * cell, pz = wz0 + h2 * cell;
            const py = hf.heightAt(px, pz);
            const big = m === MAT.ROCK || m === MAT.GRAVEL || m === MAT.CONCRETE || m === MAT.ASPHALT;
            const rad = (big ? 0.022 : 0.016) + Math.pow(h3, 2.6) * (big ? 0.1 : 0.075);
            const q = this.rot[((h4 * 64) | 0) & 63];
            const o = np * 16;
            this._setM(pArr, o, px, py + rad * 0.2, pz, q.x, q.y, q.z, q.w, rad * (1 + h1 * 0.5), rad * (0.7 + h2 * 0.4), rad * (1 + h4 * 0.4));
            const sc = stones[((h4 * 997) | 0) % stones.length];
            // tint toward the soil colour a little
            const v = 0.72 + h3 * 0.5;
            pCol[np * 3] = sc.r * v; pCol[np * 3 + 1] = sc.g * v; pCol[np * 3 + 2] = sc.b * v;
            np++;
          }
        }
        // ---- grass
        if (doGrass && md.grass > 0 && !disturbed && ng < this.maxGrass - 6) {
          const exp = gDen * md.grass * area;
          // patchiness
          const patch = 0.35 + 0.9 * hash01(Math.floor(gi / 5), Math.floor(gj / 5), 71);
          let n = Math.floor(exp * patch + hash01(gi, gj, 61));
          if (n > 5) n = 5;
          for (let t = 0; t < n && ng < this.maxGrass; t++) {
            const h1 = hash01(gi * 3 + t, gj, 81), h2 = hash01(gi, gj * 3 + t, 83), h3 = hash01(gi + t, gj - t, 89), h4 = hash01(gi, gj + t, 97);
            const px = wx0 + h1 * cell, pz = wz0 + h2 * cell;
            const py = hf.heightAt(px, pz);
            const hgt = (0.28 + h3 * 0.4) * (0.7 + patch * 0.6);
            const yaw = h4 * 6.28;
            const sy = Math.sin(yaw * 0.5), cy2 = Math.cos(yaw * 0.5);
            const o = ng * 16;
            this._setM(gArr, o, px, py - 0.02, pz, 0, sy, 0, cy2, hgt * 0.9, hgt, hgt * 0.9);
            const c = gc[((h3 * 977) | 0) % gc.length];
            const v = 0.8 + h4 * 0.4;
            gCol[ng * 3] = c.r * v; gCol[ng * 3 + 1] = c.g * v; gCol[ng * 3 + 2] = c.b * v;
            ng++;
          }
        }
      }
    }
    pebMesh.count = np;
    pebMesh.instanceMatrix.needsUpdate = true; pebMesh.instanceColor.needsUpdate = true;
    pebMesh.visible = np > 0;
    if (grassMesh) {
      grassMesh.count = ng;
      grassMesh.instanceMatrix.needsUpdate = true; grassMesh.instanceColor.needsUpdate = true;
      grassMesh.visible = ng > 0;
    }
    this.built++;
    return np;
  }

  _bounds(mesh, k) {
    const hf = this.hf, CS = this.CS, cell = hf.cell;
    const cx = k % this.nc, cz = (k / this.nc) | 0;
    const x0 = hf.minX + cx * CS * cell, z0 = hf.minZ + cz * CS * cell, sz = CS * cell;
    const midH = hf.heightAt(x0 + sz / 2, z0 + sz / 2);
    mesh.boundingSphere.center.set(x0 + sz / 2, midH, z0 + sz / 2);
    mesh.boundingSphere.radius = sz * 0.8 + 6;
  }

  update(cam, dt, timeSec, maxBuild = 2) {
    if (!this.enabled) return;
    this.time.value = timeSec;
    this.acc += dt;
    const hf = this.hf;
    const CS = this.CS, half = CS * hf.cell * 0.5;
    const pR = this.q.pebbleRadius, gR = this.q.grassRadius;
    // gather wanted chunks
    const want = [];
    const ccx = Math.floor((cam.x - hf.minX) / (CS * hf.cell)), ccz = Math.floor((cam.z - hf.minZ) / (CS * hf.cell));
    const span = Math.ceil(Math.max(pR, gR) / (CS * hf.cell)) + 1;
    for (let dz = -span; dz <= span; dz++) {
      for (let dx = -span; dx <= span; dx++) {
        const cx = ccx + dx, cz = ccz + dz;
        if (cx < 0 || cz < 0 || cx >= this.nc || cz >= this.nc) continue;
        const wx = hf.minX + (cx + 0.5) * CS * hf.cell, wz = hf.minZ + (cz + 0.5) * CS * hf.cell;
        const d = Math.hypot(wx - cam.x, wz - cam.z) - half;
        if (d < Math.max(pR, gR)) want.push([cz * this.nc + cx, d]);
      }
    }
    want.sort((a, b) => a[1] - b[1]);
    const peb = this.pebPool, gra = this.grassPool;
    // release chunks no longer wanted
    const wantSet = new Set(want.map((w) => w[0]));
    for (const [k, m] of peb.byChunk) if (!wantSet.has(k) || want.find((w) => w[0] === k)[1] > pR) { m.visible = false; m.userData.k = -1; peb.byChunk.delete(k); }
    for (const [k, m] of gra.byChunk) if (!wantSet.has(k) || want.find((w) => w[0] === k)[1] > gR) { m.visible = false; m.userData.k = -1; gra.byChunk.delete(k); }
    let budget = maxBuild;
    for (const [k, d] of want) {
      let pm = peb.byChunk.get(k), gm = gra.byChunk.get(k);
      const needP = d <= pR, needG = d <= gR && this.style.grassDensity > 0;
      if (needP && !pm) { pm = peb.items.find((m) => m.userData.k === -1); if (pm) { pm.userData.k = k; pm.userData.ver = -1; peb.byChunk.set(k, pm); } }
      if (needG && !gm) { gm = gra.items.find((m) => m.userData.k === -1); if (gm) { gm.userData.k = k; gm.userData.ver = -1; gra.byChunk.set(k, gm); } }
      if (!pm) continue;
      const ver = hf.chunkVersion[k];
      if (pm.userData.ver !== ver || (gm && gm.userData.ver !== ver)) {
        if (budget <= 0) continue;
        budget--;
        if (gm) { this._bounds(gm, k); gm.visible = true; }
        this._bounds(pm, k);
        this._buildChunk(k, pm, gm, !!gm);
        pm.userData.ver = ver; if (gm) gm.userData.ver = ver;
      }
    }
  }

  dispose() {
    for (const m of [...this.pebPool.items, ...this.grassPool.items]) { this.scene.remove(m); m.dispose(); }
    this.pebbleGeo.dispose(); this.grassGeo.dispose(); this.pebbleMat.dispose(); this.grassMat.dispose();
  }
}
