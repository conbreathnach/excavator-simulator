// Couplers that sit between the bucket linkage and a tool: tilt coupler, rotator and tiltrotator.
// Frame convention (same as the tools): origin = bucket pin, tool axis = -Y, tool "forward" = -Z, sideways = X.
// A tilt turns the tool about Z (it leans left / right), a rotation turns it about its own axis Y.
import * as THREE from 'three';
import { Builder } from './gfx.js';
import { clamp, wrapAngle } from './util.js';

const STEEL = 0x3a3f45, EDGE = 0x9aa0a8, DARK = 0x1c1e21, YEL = 0xf2b705;

export class Adapter {
  /**
   * @param {'tilt'|'rotator'|'trt'} kind
   */
  constructor(kind) {
    this.kind = kind;
    this.canTilt = kind === 'tilt' || kind === 'trt';
    this.canRotate = kind === 'rotator' || kind === 'trt';
    this.group = new THREE.Group();
    this.tilt = new THREE.Group();
    this.rot = new THREE.Group();
    this.out = this.canRotate ? this.rot : new THREE.Group();      // tools hang on this frame
    this.tiltA = 0; this.rotA = 0;
    this.colliderDefs = [];
    this.collisionPoints = [];
    this._build();
    this.hints = {
      aux1: this.canTilt ? ['Tilt left', 'Tilt right'] : null,
      aux2: this.canRotate ? ['Rotate ↺', 'Rotate ↻'] : null,
    };
  }

  /** Distance from the bucket pin to the tool pin (model units). */
  get height() { return { tilt: 0.5, rotator: 0.46, trt: 0.64 }[this.kind]; }

  _build() {
    const k = this.kind;
    const top = new Builder();
    top.cyl(0.085, 0.085, 0.5, DARK, 10, 0, 0, 0, 'x');                       // pin
    top.cyl(0.2, 0.22, 0.2, DARK, 12, 0, -0.1, 0);
    top.box(0.55, 0.14, 0.5, YEL, 0, -0.22, 0);
    this.group.add(top.build());
    this.group.add(this.tilt);
    this.tilt.position.set(0, -0.28, 0);
    const tb = new Builder();
    if (k === 'rotator') {
      // swivel housing only
      tb.cyl(0.3, 0.3, 0.16, STEEL, 16, 0, -0.1, 0);
      tb.cyl(0.24, 0.24, 0.08, EDGE, 16, 0, -0.2, 0);
      this.rot.position.set(0, -0.18, 0);
      this.collisionPoints = [[0, -0.35, 0, 0.3]];
      this.colliderDefs = [[this.group, 0, -0.3, 0, 0.3, 0.2, 0.3]];
    } else if (k === 'tilt') {
      tb.box(0.62, 0.3, 0.46, DARK, 0, -0.08, 0);
      tb.cyl(0.07, 0.07, 0.5, EDGE, 8, 0.28, -0.05, 0.0, 'z'); tb.cyl(0.07, 0.07, 0.5, EDGE, 8, -0.28, -0.05, 0.0, 'z');
      tb.box(0.5, 0.1, 0.4, YEL, 0, -0.22, 0);
      this.out.position.set(0, -0.22, 0);                      // the tool pin sits under the tilt block
      this.tilt.add(this.out);
      this.collisionPoints = [[0, -0.35, 0, 0.32]];
      this.colliderDefs = [[this.group, 0, -0.3, 0, 0.32, 0.22, 0.28]];
    } else {
      tb.box(0.62, 0.3, 0.46, DARK, 0, -0.08, 0);
      tb.cyl(0.07, 0.07, 0.5, EDGE, 8, 0.28, -0.05, 0.0, 'z'); tb.cyl(0.07, 0.07, 0.5, EDGE, 8, -0.28, -0.05, 0.0, 'z');
      tb.cyl(0.26, 0.26, 0.14, STEEL, 14, 0, -0.28, 0);
      this.rot.position.set(0, -0.36, 0);
      this.collisionPoints = [[0, -0.4, 0, 0.34]];
      this.colliderDefs = [[this.group, 0, -0.4, 0, 0.34, 0.26, 0.3]];
    }
    this.tilt.add(tb.build());
    if (this.canRotate) this.tilt.add(this.rot);
  }

  /** Move the tilt / rotation from the aux levers. */
  update(dt, c) {
    if (this.canTilt) this.tiltA = clamp(this.tiltA - c.aux1 * dt * 0.95, -0.8, 0.8);
    if (this.canRotate) this.rotA = wrapAngle(this.rotA + c.aux2 * dt * 1.5);
    this.tilt.rotation.z = this.tiltA;
    this.rot.rotation.y = this.rotA;
  }
}

export const ADAPTERS = [
  { id: 'none', name: 'Direct mount', icon: 'direct', desc: 'Tool straight on the quick coupler. Shortest, strongest, best reach.' },
  { id: 'tilt', name: 'Tilt coupler', icon: 'tilt', desc: 'Tilts the tool ±45° left and right (D-pad ◀ ▶). Grade slopes and cut ditch sides.' },
  { id: 'rotator', name: 'Rotator', icon: 'rotator', desc: 'Spins the tool a full 360° (X / B). Place pallets, pipes and buckets from any side.' },
  { id: 'trt', name: 'Tiltrotator', icon: 'trt', desc: 'Tilt ±45° and rotate 360°. The full package: every tool works at any angle.' },
];
