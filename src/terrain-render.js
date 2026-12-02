// Three.js rendering of the heightfield: chunked meshes with LOD + skirts, per-vertex strata colours and a detail shader.
import * as THREE from 'three';
import { MAT, MATS } from './terrain-data.js';
import { clamp, smoothstep, hash01, valueNoise } from './util.js';

const _n = [0, 1, 0];

/** Tileable RGBA noise texture. R=coarse, G=mid, B=fine grain, A=speckle blobs. */
export function makeNoiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const periods = [6, 18, 52, 96];
  const seeds = [11, 23, 37, 53];
  const tile = (x, y, P, seed) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const wx = ((xi % P) + P) % P, wy = ((yi % P) + P) % P;
    const wx1 = (wx + 1) % P, wy1 = (wy + 1) % P;
    const a = hash01(wx, wy, seed), b = hash01(wx1, wy, seed), c = hash01(wx, wy1, seed), d = hash01(wx1, wy1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4;
      for (let c = 0; c < 4; c++) {
        const P = periods[c];
        let v = 0, amp = 0.55, f = 1, tot = 0;
        for (let k = 0; k < 3; k++) {
          v += amp * tile((x / size) * P * f, (y / size) * P * f, P * f, seeds[c] + k * 7);
          tot += amp; amp *= 0.5; f *= 2;
        }
        v /= tot;
        if (c === 3) v = clamp((v - 0.35) * 2.4, 0, 1);
        data[o + c] = Math.round(clamp(v, 0, 1) * 255);
      }
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function makeTerrainMaterial(noiseTex, opts = {}) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const tri = opts.triplanar !== false;
  const uniforms = { uNoise: { value: noiseTex }, uDetail: { value: opts.detail ?? 1 } };
  mat.userData.uniforms = uniforms;
  mat.customProgramCacheKey = () => 'terrain' + (tri ? 'T' : 'P');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = uniforms.uNoise;
    shader.uniforms.uDetail = uniforms.uDetail;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTPos; varying vec3 vTNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTPos = position; vTNrm = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; uniform float uDetail; varying vec3 vTPos; varying vec3 vTNrm;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 tnw = normalize(vTNrm);
        vec4 nA, nB, nC;
        ${tri ? `
        vec3 aw = pow(abs(tnw), vec3(5.0)); aw /= (aw.x + aw.y + aw.z);
        nA = texture2D(uNoise, vTPos.xz * 0.043) * aw.y + texture2D(uNoise, vTPos.xy * 0.043) * aw.z + texture2D(uNoise, vTPos.zy * 0.043) * aw.x;
        nB = texture2D(uNoise, vTPos.xz * 0.31 + 0.37) * aw.y + texture2D(uNoise, vTPos.xy * 0.31 + 0.37) * aw.z + texture2D(uNoise, vTPos.zy * 0.31 + 0.37) * aw.x;
        nC = texture2D(uNoise, vTPos.xz * 1.9 + 0.71) * aw.y + texture2D(uNoise, vTPos.xy * 1.9 + 0.71) * aw.z + texture2D(uNoise, vTPos.zy * 1.9 + 0.71) * aw.x;
        ` : `
        nA = texture2D(uNoise, vTPos.xz * 0.043);
        nB = texture2D(uNoise, vTPos.xz * 0.31 + 0.37);
        nC = texture2D(uNoise, vTPos.xz * 1.9 + 0.71);
        `}
        float lum = (nA.r - 0.5) * 0.22 + (nB.g - 0.5) * 0.16 + (nC.b - 0.5) * 0.14;
        diffuseColor.rgb *= 1.0 + lum * uDetail;
        float speck = nC.a * smoothstep(0.55, 0.9, nB.b);
        diffuseColor.rgb *= 1.0 - speck * 0.20 * uDetail;
        diffuseColor.rgb += smoothstep(0.8, 0.95, nC.a) * 0.03 * uDetail;`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 pw = vec3(nB.r - 0.5, 0.0, nC.g - 0.5) * 0.35 * uDetail;
          normal = normalize(normal + (viewMatrix * vec4(pw, 0.0)).xyz);
        }`
      );
  };
  return mat;
}

const CS_DEFAULT = 32;

export class TerrainRenderer {
  constructor(hf, scene, opts = {}) {
    this.hf = hf;
    this.scene = scene;
    this.opts = Object.assign({ lod0: 75, lod1: 160, viewDist: 520, castShadow: true, triplanar: true, rebuildBudgetMs: 3.5 }, opts);
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    scene.add(this.group);
    this.noiseTex = opts.noiseTex || makeNoiseTexture();
    this.material = makeTerrainMaterial(this.noiseTex, { triplanar: this.opts.triplanar });
    this.CS = hf.chunk;
    this.nc = hf.nChunks;
    this.pal = new Float32Array(MATS.length * 3);
    this.setPalette(hf.palette);
    this.indexAttr = [];
    for (let lod = 0; lod < 3; lod++) this.indexAttr[lod] = this._makeIndex(lod);
    this.chunks = [];
    const CS = this.CS, cell = hf.cell;
    for (let cz = 0; cz < this.nc; cz++) {
      for (let cx = 0; cx < this.nc; cx++) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
        mesh.frustumCulled = true;
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = true;
        mesh.visible = false;
        const wx = hf.minX + (cx + 0.5) * CS * cell, wz = hf.minZ + (cz + 0.5) * CS * cell;
        const chunk = { cx, cz, k: cz * this.nc + cx, mesh, geoms: [null, null, null], geomVer: [0, 0, 0], lod: -1, wx, wz, dist: 0 };
        this.chunks.push(chunk);
        this.group.add(mesh);
      }
    }
    this.stats = { rebuilt: 0, visible: 0, tris: 0 };
    this.waterLevel = hf.waterLevel;
  }

  setPalette(hexes) {
    const c = new THREE.Color();
    for (let i = 0; i < MATS.length; i++) {
      c.setHex(hexes[i] ?? MATS[i].color);
      this.pal[i * 3] = c.r; this.pal[i * 3 + 1] = c.g; this.pal[i * 3 + 2] = c.b;
    }
    const alt = this.hf.grassAlt ?? 0xa89a4a;
    c.setHex(alt);
    this.grassAlt = [c.r, c.g, c.b];
    this.palVersion = (this.palVersion || 0) + 1;
  }

  _makeIndex(lod) {
    const nv = this.CS / (1 << lod) + 1;
    const quads = (nv - 1) * (nv - 1);
    const skirtQuads = 4 * (nv - 1);
    const idx = new Uint16Array((quads + skirtQuads) * 6);
    let o = 0;
    for (let a = 0; a < nv - 1; a++) {
      for (let b = 0; b < nv - 1; b++) {
        const v00 = a * nv + b, v10 = v00 + 1, v01 = v00 + nv, v11 = v01 + 1;
        idx[o++] = v00; idx[o++] = v01; idx[o++] = v10;
        idx[o++] = v10; idx[o++] = v01; idx[o++] = v11;
      }
    }
    const base = nv * nv;
    // skirts: edges N(a=0), S(a=nv-1), W(b=0), E(b=nv-1)
    const edge = (e, k) => {
      if (e === 0) return k;                 // north: (0,k)
      if (e === 1) return (nv - 1) * nv + k; // south
      if (e === 2) return k * nv;            // west
      return k * nv + (nv - 1);              // east
    };
    for (let e = 0; e < 4; e++) {
      for (let k = 0; k < nv - 1; k++) {
        const m0 = edge(e, k), m1 = edge(e, k + 1), s0 = base + e * nv + k, s1 = s0 + 1;
        if (e === 0 || e === 3) { // N and E: outward -Z / +X
          idx[o++] = m0; idx[o++] = m1; idx[o++] = s0;
          idx[o++] = m1; idx[o++] = s1; idx[o++] = s0;
        } else if (e === 1) {     // S: outward +Z
          idx[o++] = m1; idx[o++] = m0; idx[o++] = s1;
          idx[o++] = m0; idx[o++] = s0; idx[o++] = s1;
        } else {                  // W: outward -X
          idx[o++] = m1; idx[o++] = m0; idx[o++] = s0;
          idx[o++] = m1; idx[o++] = s0; idx[o++] = s1;
        }
      }
    }
    return new THREE.BufferAttribute(idx, 1);
  }

  _geometry(chunk, lod) {
    let g = chunk.geoms[lod];
    if (g) return g;
    const nv = this.CS / (1 << lod) + 1;
    const nvert = nv * nv + 4 * nv;
    g = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(nvert * 3), 3);
    const nor = new THREE.BufferAttribute(new Float32Array(nvert * 3), 3);
    const col = new THREE.BufferAttribute(new Float32Array(nvert * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage); nor.setUsage(THREE.DynamicDrawUsage); col.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pos);
    g.setAttribute('normal', nor);
    g.setAttribute('color', col);
    g.setIndex(this.indexAttr[lod]);
    g.boundingBox = new THREE.Box3();
    g.boundingSphere = new THREE.Sphere();
    chunk.geoms[lod] = g;
    return g;
  }

  /** Compute the vertex colour for vertex idx given its smoothed normal. Writes linear rgb into out[0..2]. */
  vertexColor(idx, ny, out) {
    const hf = this.hf, pal = this.pal;
    const m = hf.surfaceMatIdx(idx);
    let r = pal[m * 3], g = pal[m * 3 + 1], b = pal[m * 3 + 2];
    const t = hf.tint[idx] / 255 - 0.5;
    let v = 1 + t * 0.22;
    {
      const W0 = hf.W, i0 = idx % W0, j0 = (idx / W0) | 0;
      const nx = i0 * hf.cell, nz = j0 * hf.cell;
      const lf = valueNoise(nx * 0.035, nz * 0.035, 21) * 0.65 + valueNoise(nx * 0.13, nz * 0.13, 22) * 0.35;
      v *= 0.86 + lf * 0.3;
      if (m !== MAT.GRASS && m !== MAT.SNOW) { // subtle hue drift between warm / cool
        const hd = (valueNoise(nx * 0.02, nz * 0.02, 5) - 0.5) * 0.16;
        r *= 1 + hd; b *= 1 - hd;
      }
    }
    if (m === MAT.GRASS) {
      // dry / lush patches: smooth low-frequency noise
      const W = hf.W, i = idx % W, j = (idx / W) | 0;
      const x = i * hf.cell, z = j * hf.cell;
      const k = smoothstep(0.25, 0.85, valueNoise(x * 0.045, z * 0.045, 3) * 0.7 + valueNoise(x * 0.17, z * 0.17, 9) * 0.3);
      r += (this.grassAlt[0] - r) * k * 0.6; g += (this.grassAlt[1] - g) * k * 0.6; b += (this.grassAlt[2] - b) * k * 0.6;
    }
    // steep slopes show subsoil / rock
    const steep = smoothstep(0.42, 0.72, 1 - ny);
    if (steep > 0 && (m === MAT.GRASS || m === MAT.SNOW || m === MAT.SAND || m === MAT.TOPSOIL)) {
      const km = m === MAT.SAND ? 0.25 : 0.7;
      const rk = hf.rockMat * 3;
      const s = steep * km;
      r += (pal[rk] - r) * s; g += (pal[rk + 1] - g) * s; b += (pal[rk + 2] - b) * s;
    }
    // wet ground near the water table
    const hh = hf.h[idx];
    const wl = hf.waterLevel;
    if (wl > -1000 && hh < wl + 0.7 && m !== MAT.ROCK && m !== MAT.ASPHALT && m !== MAT.CONCRETE) {
      const wet = smoothstep(wl + 0.7, wl - 0.05, hh);
      v *= 1 - 0.42 * wet;
      const mk = MAT.MUD * 3;
      r += (pal[mk] - r) * wet * 0.5; g += (pal[mk + 1] - g) * wet * 0.5; b += (pal[mk + 2] - b) * wet * 0.5;
    }
    const rut = hf.rut[idx];
    if (rut) v *= 1 - (rut / 255) * 0.34;
    out[0] = r * v; out[1] = g * v; out[2] = b * v;
  }

  _fill(chunk, lod) {
    const hf = this.hf, CS = this.CS, W = hf.W, cell = hf.cell;
    const s = 1 << lod, nv = CS / s + 1;
    const g = this._geometry(chunk, lod);
    const pos = g.attributes.position.array, nor = g.attributes.normal.array, col = g.attributes.color.array;
    const ci = chunk.cx * CS, cj = chunk.cz * CS;
    const h = hf.h;
    const c3 = this._c3 || (this._c3 = [0, 0, 0]);
    let minY = 1e9, maxY = -1e9;
    let o = 0;
    for (let a = 0; a < nv; a++) {
      const j = cj + a * s;
      for (let b = 0; b < nv; b++) {
        const i = ci + b * s;
        const idx = j * W + i;
        const y = h[idx];
        pos[o] = hf.minX + i * cell; pos[o + 1] = y; pos[o + 2] = hf.minZ + j * cell;
        hf.vertexNormal(i, j, _n, (lod === 0 || a === 0 || b === 0 || a === nv - 1 || b === nv - 1) ? 1 : s);
        nor[o] = _n[0]; nor[o + 1] = _n[1]; nor[o + 2] = _n[2];
        this.vertexColor(idx, _n[1], c3);
        col[o] = c3[0]; col[o + 1] = c3[1]; col[o + 2] = c3[2];
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        o += 3;
      }
    }
    // skirts
    const skirt = 0.6 + s * 0.45;
    const base = nv * nv * 3;
    const edgeIdx = (e, k) => (e === 0 ? k : e === 1 ? (nv - 1) * nv + k : e === 2 ? k * nv : k * nv + (nv - 1));
    for (let e = 0; e < 4; e++) {
      for (let k = 0; k < nv; k++) {
        const src = edgeIdx(e, k) * 3, dst = base + (e * nv + k) * 3;
        pos[dst] = pos[src]; pos[dst + 1] = pos[src + 1] - skirt; pos[dst + 2] = pos[src + 2];
        nor[dst] = nor[src]; nor[dst + 1] = nor[src + 1]; nor[dst + 2] = nor[src + 2];
        col[dst] = col[src]; col[dst + 1] = col[src + 1]; col[dst + 2] = col[src + 2];
      }
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    const x0 = hf.minX + ci * cell, z0 = hf.minZ + cj * cell, sz = CS * cell;
    g.boundingBox.set(new THREE.Vector3(x0, minY - skirt, z0), new THREE.Vector3(x0 + sz, maxY, z0 + sz));
    g.boundingBox.getBoundingSphere(g.boundingSphere);
    chunk.geomVer[lod] = hf.chunkVersion[chunk.k];
    this.stats.rebuilt++;
    return g;
  }

  /** Build every chunk at the coarsest LOD (used while loading) and optionally the near ones fully. */
  buildAll(camPos) {
    for (const c of this.chunks) {
      this._fill(c, 2);
      c.mesh.geometry = c.geoms[2];
      c.lod = 2;
      c.mesh.visible = true;
    }
    if (camPos) this.update(camPos, 1e9);
  }

  /** Call once per frame. Chooses LOD / visibility and rebuilds dirty chunks within the time budget. */
  update(cam, budgetMs = this.opts.rebuildBudgetMs) {
    const hf = this.hf, { lod0, lod1, viewDist } = this.opts;
    const t0 = performance.now();
    const half = this.CS * hf.cell * 0.5;
    const stale = [];
    let vis = 0, tris = 0;
    for (let n = 0; n < this.chunks.length; n++) {
      const c = this.chunks[n];
      const dx = cam.x - c.wx, dz = cam.z - c.wz;
      const d = Math.max(0, Math.sqrt(dx * dx + dz * dz) - half * 1.2);
      c.dist = d;
      if (d > viewDist) { c.mesh.visible = false; continue; }
      let want = d < lod0 ? 0 : d < lod1 ? 1 : 2;
      // hysteresis
      if (c.lod >= 0 && want !== c.lod) {
        const th = c.lod < want ? (want === 1 ? lod0 : lod1) : (c.lod === 1 ? lod0 : lod1);
        if (Math.abs(d - th) < 7) want = c.lod;
      }
      if (want !== c.lod) {
        c.lod = want;
        if (!c.geoms[want] || c.geomVer[want] !== hf.chunkVersion[c.k]) { stale.push(c); }
        if (c.geoms[want]) c.mesh.geometry = c.geoms[want];
        c.mesh.castShadow = this.opts.castShadow && want === 0;
      } else if (c.geomVer[c.lod] !== hf.chunkVersion[c.k]) {
        stale.push(c);
      }
      if (!c.geoms[c.lod]) { /* first build happens below */ }
      c.mesh.visible = !!c.geoms[c.lod];
      vis++;
    }
    if (stale.length) {
      stale.sort((a, b) => a.dist - b.dist);
      for (let n = 0; n < stale.length; n++) {
        const c = stale[n];
        const first = !c.geoms[c.lod];
        this._fill(c, c.lod);
        c.mesh.geometry = c.geoms[c.lod];
        c.mesh.castShadow = this.opts.castShadow && c.lod === 0;
        c.mesh.visible = true;
        if (!first && performance.now() - t0 > budgetMs) break;
      }
    }
    // clear dirty list (versions already handled by per-geometry comparison)
    if (hf.dirtyList.length) {
      for (let i = 0; i < hf.dirtyList.length; i++) hf.dirtyFlag[hf.dirtyList[i]] = 0;
      hf.dirtyList.length = 0;
    }
    this.stats.visible = vis;
  }

  dispose() {
    for (const c of this.chunks) for (const g of c.geoms) g && g.dispose();
    this.scene.remove(this.group);
    this.material.dispose();
  }
}
