// Instanced crawler track pads that circulate around a stadium-shaped loop.
import * as THREE from 'three';

const X = new THREE.Vector3(1, 0, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();

export function padGeometry(w = 0.6, pitch = 0.19, th = 0.07) {
  const parts = [];
  const base = new THREE.BoxGeometry(w, th, pitch * 0.92);
  parts.push(base);
  const ridge = new THREE.BoxGeometry(w * 0.96, th * 0.7, pitch * 0.22);
  ridge.translate(0, th * 0.75, pitch * 0.12);
  parts.push(ridge);
  const side = new THREE.BoxGeometry(w * 1.02, th * 0.5, pitch * 0.4);
  side.translate(0, -th * 0.1, 0);
  parts.push(side);
  // merge (non-indexed, attributes: position/normal)
  let pos = [], nor = [];
  for (const g of parts) {
    const ng = g.toNonIndexed();
    pos = pos.concat(Array.from(ng.attributes.position.array));
    nor = nor.concat(Array.from(ng.attributes.normal.array));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return geo;
}

export class TrackLoop {
  /**
   * @param {number} zFront z of the idler centre (negative = forward)
   * @param {number} zRear  z of the sprocket centre
   * @param {number} cy     wheel centre height
   * @param {number} R      loop radius (pad centre line)
   */
  constructor(zFront, zRear, cy, R, width = 0.6, pitch = 0.19, material) {
    this.zF = zFront; this.zR = zRear; this.cy = cy; this.R = R;
    this.straight = zRear - zFront;
    this.len = 2 * this.straight + 2 * Math.PI * R;
    this.count = Math.max(8, Math.round(this.len / pitch));
    this.pitch = this.len / this.count;
    this.geo = padGeometry(width, this.pitch, 0.07);
    this.mat = material || new THREE.MeshLambertMaterial({ color: 0x1e2023 });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, this.count);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.offset = 0;
    this.update(0);
  }
  /** Advance by `ds` metres of belt travel (positive = machine moving forward) */
  update(ds) {
    this.offset = (this.offset + ds) % this.len;
    if (this.offset < 0) this.offset += this.len;
    const { straight: S, R, zF, zR, cy, len } = this;
    const arc = Math.PI * R;
    for (let i = 0; i < this.count; i++) {
      let s = (this.offset + i * this.pitch) % len;
      let pz, py, tz, ty;
      if (s < S) { pz = zF + s; py = cy - R; tz = 1; ty = 0; }
      else if (s < S + arc) {
        const th = -Math.PI / 2 + (s - S) / R;
        pz = zR + R * Math.cos(th); py = cy + R * Math.sin(th); tz = -Math.sin(th); ty = Math.cos(th);
      } else if (s < 2 * S + arc) {
        const q = s - S - arc; pz = zR - q; py = cy + R; tz = -1; ty = 0;
      } else {
        const th = Math.PI / 2 + (s - 2 * S - arc) / R;
        pz = zF + R * Math.cos(th); py = cy + R * Math.sin(th); tz = -Math.sin(th); ty = Math.cos(th);
      }
      // outward normal n = (na, nb) = (ty, -tz) in (z,y) plane
      const na = ty, nb = -tz;
      _b.set(0, nb, na);            // local Y = outward normal
      _a.set(0, -na, nb);           // local Z (tangent, up to sign)
      _m.makeBasis(X, _b, _a);
      _m.setPosition(0, py, pz);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
