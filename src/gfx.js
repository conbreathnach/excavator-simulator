// Geometry helpers: a Builder that bakes many primitives (with vertex colours) into a handful of merged meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const SHARED = {
  solid: new THREE.MeshLambertMaterial({ vertexColors: true }),
  flat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
  glass: new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.26, depthWrite: false }),
  emissive: new THREE.MeshBasicMaterial({ vertexColors: true }),
  double: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
};

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();

export function colorOf(c) {
  if (c && c.isColor) return c;
  return _c.set(c);
}

export class Builder {
  constructor() { this.buckets = new Map(); }
  /** Add any geometry. m: optional Matrix4. */
  geo(geometry, color, m, key = 'solid') {
    let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (g.attributes.uv) g.deleteAttribute('uv');
    if (g.attributes.uv1) g.deleteAttribute('uv1');
    if (m) g.applyMatrix4(m);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    const cc = colorOf(color);
    for (let i = 0; i < n; i++) { col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (!g.attributes.normal) g.computeVertexNormals();
    let arr = this.buckets.get(key);
    if (!arr) this.buckets.set(key, (arr = []));
    arr.push(g);
    return this;
  }
  static matrix(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    _e.set(rx, ry, rz, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    return new THREE.Matrix4().compose(_p, _q, _s);
  }
  box(w, h, d, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, key = 'solid') {
    return this.geo(new THREE.BoxGeometry(w, h, d), color, Builder.matrix(x, y, z, rx, ry, rz), key);
  }
  /** Cylinder along Y by default; axis 'x' or 'z' reorients it. */
  cyl(rTop, rBot, h, color, seg = 10, x = 0, y = 0, z = 0, axis = 'y', key = 'solid', rx = 0, ry = 0, rz = 0) {
    let g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    else if (axis === 'z') g.rotateX(Math.PI / 2);
    return this.geo(g, color, Builder.matrix(x, y, z, rx, ry, rz), key);
  }
  sphere(r, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, seg = 8, key = 'solid') {
    return this.geo(new THREE.SphereGeometry(r, seg, Math.max(4, seg >> 1)), color, Builder.matrix(x, y, z, 0, 0, 0, sx, sy, sz), key);
  }
  plane(w, h, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, key = 'glass') {
    return this.geo(new THREE.PlaneGeometry(w, h), color, Builder.matrix(x, y, z, rx, ry, rz), key);
  }
  /** Extrude a 2D profile given as [[u,v],...] (u forward, v up) into a beam centred on x=0 with `width`; forward maps to -Z. */
  beam(points, width, color, x = 0, y = 0, z = 0, key = 'solid', ry = 0) {
    const shape = new THREE.Shape();
    points.forEach((p, i) => (i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1])));
    const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 4 });
    g.rotateY(Math.PI / 2);
    g.translate(-width / 2, 0, 0);
    return this.geo(g, color, Builder.matrix(x, y, z, 0, ry, 0), key);
  }
  /** Extrude a profile given in the XY plane [[x,y],...] with thickness (along Z, centred). */
  plate(points, thickness, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, key = 'solid') {
    const shape = new THREE.Shape();
    points.forEach((p, i) => (i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1])));
    const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 4 });
    g.translate(0, 0, -thickness / 2);
    return this.geo(g, color, Builder.matrix(x, y, z, rx, ry, rz), key);
  }
  /** A rounded-corner box (stadium-ish) built from a box + small bevel look; cheap faceted. */
  slab(w, h, d, color, x = 0, y = 0, z = 0, key = 'solid') { return this.box(w, h, d, color, x, y, z, 0, 0, 0, key); }
  /** Thin rod between two points. */
  rod(a, b, r, color, seg = 6, key = 'solid') {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    return this.geo(g, color, m, key);
  }
  /** Build merged meshes into a group. */
  build(opts = {}) {
    const group = new THREE.Group();
    for (const [key, list] of this.buckets) {
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      const mat = (opts.materials && opts.materials[key]) || SHARED[key] || SHARED.solid;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = key !== 'glass' && key !== 'emissive' && opts.shadow !== false;
      mesh.receiveShadow = key !== 'glass' && opts.receive !== false;
      mesh.name = key;
      group.add(mesh);
    }
    return group;
  }
}

/** Deterministic lumpy rock geometry (low poly). */
export function rockGeometry(seed = 1, detail = 0, rough = 0.28, flatten = 0.8) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const pos = g.attributes.position;
  let s = seed >>> 0 || 1;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  // per-vertex displacement keyed by direction so duplicates (non-indexed) stay welded
  const map = new Map();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let d = map.get(key);
    if (d === undefined) { d = 1 + (rnd() - 0.5) * 2 * rough; map.set(key, d); }
    v.multiplyScalar(d);
    v.y *= flatten;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export function disposeObject(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material && !Object.values(SHARED).includes(o.material)) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
    }
  });
}
