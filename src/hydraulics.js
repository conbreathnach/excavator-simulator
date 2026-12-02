// Visual hydraulic cylinders (barrel + chrome rod) that stretch between two pins.
import * as THREE from 'three';
import { SHARED } from './gfx.js';

const UP = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const _q = new THREE.Quaternion();

const barrelGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1).translate(0, 0.5, 0);
const rodGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1).translate(0, 0.5, 0);
const eyeGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1).rotateZ(Math.PI / 2);
const MAT_BARREL = new THREE.MeshLambertMaterial({ color: 0x2b2e32 });
const MAT_ROD = new THREE.MeshLambertMaterial({ color: 0xd5d9dc });
const MAT_EYE = new THREE.MeshLambertMaterial({ color: 0x1b1c1e });

export class Cylinder3D extends THREE.Group {
  /** @param {number} barrelR barrel radius @param {number} rodR rod radius @param {number} barrelLen barrel length */
  constructor(barrelR = 0.1, rodR = 0.055, barrelLen = 1.2) {
    super();
    this.barrelLen = barrelLen;
    this.barrel = new THREE.Mesh(barrelGeo, MAT_BARREL);
    this.barrel.scale.set(barrelR, barrelLen, barrelR);
    this.cap = new THREE.Mesh(barrelGeo, MAT_BARREL);
    this.rod = new THREE.Mesh(rodGeo, MAT_ROD);
    this.rod.scale.set(rodR, 1, rodR);
    this.eyeA = new THREE.Mesh(eyeGeo, MAT_EYE);
    this.eyeA.scale.set(barrelR * 1.5, barrelR * 1.7, barrelR * 1.7);
    this.eyeB = new THREE.Mesh(eyeGeo, MAT_EYE);
    this.eyeB.scale.set(rodR * 2.2, rodR * 2.6, rodR * 2.6);
    this.add(this.barrel, this.rod, this.eyeA, this.eyeB);
    for (const m of [this.barrel, this.rod]) { m.castShadow = true; }
    this.length = 1;
  }
  /** Stretch between two points given in the parent's frame. */
  set(a, b) {
    _d.subVectors(b, a);
    const len = _d.length();
    this.length = len;
    this.position.copy(a);
    if (len > 1e-5) {
      _d.multiplyScalar(1 / len);
      _q.setFromUnitVectors(UP, _d);
      this.quaternion.copy(_q);
    }
    const bl = Math.min(this.barrelLen, len * 0.62);
    this.barrel.scale.y = bl;
    // rod runs from inside the barrel to the far pin
    const start = bl * 0.55;
    this.rod.position.y = start;
    this.rod.scale.y = Math.max(0.01, len - start);
    this.eyeA.position.y = 0;
    this.eyeB.position.y = len;
  }
}

/** Simple link bar between two points (used for the bucket linkage). */
export class Link3D extends THREE.Mesh {
  constructor(w = 0.1, d = 0.05, color = 0x2a2d31) {
    super(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color }));
    this.w = w; this.d = d;
    this.castShadow = true;
  }
  set(a, b) {
    _d.subVectors(b, a);
    const len = _d.length();
    this.position.copy(a);
    _d.multiplyScalar(1 / Math.max(len, 1e-5));
    this.quaternion.setFromUnitVectors(UP, _d);
    this.scale.set(this.w, len, this.d);
  }
}
