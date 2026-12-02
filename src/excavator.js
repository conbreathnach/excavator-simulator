// The excavator: procedural model, planar kinematics, hydraulics, tracks and cab animation.
import * as THREE from 'three';
import { Builder } from './gfx.js';
import { Cylinder3D, Link3D } from './hydraulics.js';
import { TrackLoop } from './tracks.js';
import { buildCab, drawMonitor } from './cab.js';
import { G, MACHINES, LIVERIES, rot2, solveLinkage, makeGeom } from './machine-geom.js';
import { clamp, damp, approach, DEG, wrapAngle, smoothstep } from './util.js';

const STEEL = 0x30343a, DARK = 0x1d1f22, LIGHTSTEEL = 0x70767d, BLACK = 0x101112;
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _a = [0, 0];
const _n = [0, 1, 0];

// max joint speeds (rad/s) for the standard class
const SPD = { boomUp: 0.62, boomDown: 0.78, arm: 0.9, bucket: 1.25, swing: 0.95, blade: 0.5 };

export class Excavator {
  constructor(opts = {}) {
    this.cls = MACHINES[opts.cls] || MACHINES.standard;
    this.geom = makeGeom(this.cls);
    this.hasBlade = !!this.cls.blade;
    this.livery = LIVERIES.find((l) => l.id === opts.livery) || LIVERIES[0];
    this.S = this.cls.scale;
    this.root = new THREE.Group();
    this.root.name = 'excavator';
    this.model = new THREE.Group();
    this.model.scale.setScalar(this.S);
    this.root.add(this.model);
    const s = (this.s = {
      x: 0, z: 0, y: 0, yaw: 0, pitch: 0, roll: 0,
      swing: 0, boom: 0.38, arm: -1.6, bucket: -0.8, blade: 0.35,
      vBoom: 0, vArm: 0, vBucket: 0, vSwing: 0, vBlade: 0,
      vL: 0, vR: 0, speed: 0,
      engineOn: true, rpm: 900, load: 0, fuel: 1, hours: 0, locked: false,
      travelHi: true, lights: 0, wipers: false, beacon: false, horn: false,
      resist: 0, flow: 1, slip: 0, tilt: 0, rollWarn: false, blocked: 0,
    });
    this.colliderDefs = [];
    this.attachment = null;
    this._ctl = null;
    this._monT = 0;
    this._lever = { lx: 0, ly: 0, rx: 0, ry: 0, tl: 0, tr: 0 };
    this.linkage = { J: [0, 0], K: [0, 0] };
    this._build();
    this.setAttachment(null);
    this.updateKinematics();
  }

  // ------------------------------------------------------------------ build
  _build() {
    const { color, accent } = this.livery;
    const g = this.geom;
    if (this.cls.under === 'wheels') this._buildUnderWheels(); else this._buildUnderTracks();
    this._buildHouse(color, accent);
    this._buildBoomArm(color, accent);
    this.model.add(this.under, this.house);
    this.eye = new THREE.Object3D();
    this.eye.position.set(...g.eye);
    this.house.add(this.eye);
    this._buildLights();
    this.colliderDefs = this._makeColliders();
  }

  /** Kinematic collision boxes [group, cx,cy,cz, hx,hy,hz] in model units (they are pushed through the physics world). */
  _makeColliders() {
    const g = this.geom, kb = g.kb, ka = g.ka, rise = g.cabRise;
    const defs = [];
    if (this.cls.under === 'wheels') {
      const wz = g.trackLen / 2;
      for (const sx of [-1, 1]) for (const z of [-wz, wz]) defs.push([this.under, sx * g.gauge / 2, 0.62, z, 0.27, 0.62, 0.62]);
      defs.push([this.under, 0, 0.82, 0, 1.15, 0.32, wz + 0.4]);
    } else {
      for (const sx of [-1, 1]) defs.push([this.under, sx * g.gauge / 2, 0.5, 0, g.padW / 2 + 0.02, 0.5, g.trackLen / 2 + 0.3]);
      defs.push([this.under, 0, 0.75, 0, Math.min(1.0, g.gauge / 2 - g.padW / 2), 0.3, g.trackLen / 2 - 0.35]);
    }
    const hz0 = g.houseFront + 0.7, hz1 = g.houseRear;               // hood + counterweight (the cab is a separate box)
    defs.push([this.house, 0, 0.9, (hz0 + hz1) / 2 + 0.2, 1.45, 0.65, (hz1 - hz0) / 2 - 0.2]);
    defs.push([this.house, -1.05, 1.3 + rise, -0.95, 0.55, 0.75, 0.9]);
    if (rise > 0) defs.push([this.house, -1.05, 0.3 + rise / 2, -0.95, 0.5, rise / 2 + 0.05, 0.85]);
    defs.push([this.boom, 0, 0.55, -g.boomLen / 2, 0.27, 0.55, g.boomLen / 2 + 0.05]);
    defs.push([this.arm, 0, 0.0, -g.armLen / 2, 0.2, 0.3, g.armLen / 2 + 0.02]);
    if (this.hasBlade) defs.push([this.blade, 0, -0.02, -1.44, this.bladeW / 2, 0.38, 0.1]);
    return defs;
  }

  // ------------------------------------------------------------------ undercarriage: tracks
  _buildUnderTracks() {
    const g = this.geom, u = (this.under = new THREE.Group());
    u.name = 'under';
    const b = new Builder();
    const gx = g.gauge / 2, TL = g.trackLen, pw = g.padW;
    const zF = -TL / 2, zR = TL / 2;
    const cy = 0.51, R = 0.433;
    this.trackDims = { zF, zR, cy, R, gx };
    const frameW = Math.min(0.5, pw * 0.78);
    const steel = this.cls.rubber ? 0x2b2e33 : STEEL;
    const nRoll = Math.max(3, Math.round(TL / 0.74));
    for (const sx of [-1, 1]) {
      const x = sx * gx;
      b.box(frameW, 0.46, TL + 0.25, steel, x, 0.62, 0);                       // track frame
      b.box(frameW + 0.04, 0.1, TL - 0.2, DARK, x, 0.87, 0);                   // top guard
      b.box(0.08, 0.3, TL - 0.3, DARK, x + sx * (pw / 2 - 0.02), 0.72, 0);     // outer skirt
      for (let i = 0; i < nRoll; i++) b.cyl(0.12, 0.12, frameW - 0.12, 0x2a2c30, 10, x, 0.24, zF + 0.5 + (i * (TL - 1.0)) / (nRoll - 1), 'x'); // bottom rollers
      for (let i = 0; i < 2; i++) b.cyl(0.08, 0.08, frameW - 0.16, 0x2a2c30, 8, x, 0.97, -TL * 0.19 + i * TL * 0.38, 'x');      // carrier rollers
      b.box(Math.min(0.6, pw + 0.05), 0.62, 0.7, steel, x, 0.58, zR + 0.1);   // final drive housing
    }
    // car body / X-frame, slewing ring
    const bodyW = Math.min(2.15, g.gauge - pw - 0.05), bodyL = Math.min(2.6, TL * 0.7);
    b.box(bodyW, 0.5, bodyL, steel, 0, 0.74, 0);
    b.box(bodyW - 0.15, 0.12, bodyL - 0.3, DARK, 0, 1.0, 0);
    b.cyl(Math.min(1.08, bodyW / 2 + 0.01), Math.min(1.12, bodyW / 2 + 0.05), 0.16, 0x23262a, 24, 0, 1.06, 0);
    // blade mounting lugs on carbody (or a plain front plate without a blade)
    const bz = -(TL / 2 - 0.35);
    if (this.cls.blade) { b.box(0.2, 0.4, 0.5, steel, -(bodyW / 2 - 0.1), 0.7, bz); b.box(0.2, 0.4, 0.5, steel, bodyW / 2 - 0.1, 0.7, bz); b.box(0.3, 0.3, 0.3, steel, 0, 0.3, bz - 0.02); }
    else b.box(bodyW - 0.3, 0.5, 0.12, steel, 0, 0.74, -bodyL / 2 - 0.05);
    u.add(b.build());
    // track pad loops
    const padMat = new THREE.MeshLambertMaterial({ color: this.cls.rubber ? 0x111214 : 0x1a1c1f });
    this.trackL = new TrackLoop(zF, zR, cy, R, pw, 0.19, padMat);
    this.trackR = new TrackLoop(zF, zR, cy, R, pw, 0.19, padMat);
    this.trackL.mesh.position.x = -gx; this.trackR.mesh.position.x = gx;
    u.add(this.trackL.mesh, this.trackR.mesh);
    // spinning wheels (idler + sprocket) so rotation is visible
    this.wheels = [];
    const wheelGeoB = new Builder();
    wheelGeoB.cyl(0.36, 0.36, frameW - 0.06, 0x25282c, 16, 0, 0, 0, 'x');
    wheelGeoB.cyl(0.2, 0.2, frameW, 0x3c4147, 12, 0, 0, 0, 'x');
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      wheelGeoB.cyl(0.035, 0.035, frameW + 0.04, 0x888d94, 6, 0, Math.sin(a) * 0.28, Math.cos(a) * 0.28, 'x');
    }
    const wheelProto = wheelGeoB.build();
    for (const sx of [-1, 1]) {
      for (const z of [zF, zR]) {
        const w = wheelProto.clone();
        w.position.set(sx * gx, cy, z);
        w.userData.r = z === zF ? 0.4 : 0.42;
        u.add(w);
        this.wheels.push({ obj: w, side: sx, r: w.userData.r });
      }
    }
    if (this.hasBlade) this._buildBlade(bz, 2 * g.footHW - 0.1); else this._noBlade();
  }

  // ------------------------------------------------------------------ undercarriage: wheels + outriggers
  _buildUnderWheels() {
    const g = this.geom, u = (this.under = new THREE.Group());
    u.name = 'under';
    const b = new Builder();
    const gx = g.gauge / 2, wb = g.trackLen, wz = wb / 2;
    const R = 0.62, W = 0.5;
    this.trackDims = { zF: -wz, zR: wz, cy: R, R, gx };
    const steel = STEEL;
    // chassis frame, axles and diffs
    b.box(1.5, 0.55, wb + 0.9, steel, 0, 0.78, 0);
    b.box(gx * 2 - W + 0.1, 0.2, 0.34, DARK, 0, R, -wz);              // front axle
    b.box(gx * 2 - W + 0.1, 0.2, 0.34, DARK, 0, R, wz);               // rear axle
    b.cyl(0.26, 0.26, 0.4, 0x23262a, 12, 0, R, -wz, 'z');
    b.cyl(0.26, 0.26, 0.4, 0x23262a, 12, 0, R, wz, 'z');
    b.cyl(1.08, 1.12, 0.16, 0x23262a, 24, 0, 1.06, 0);               // slewing ring
    b.box(1.9, 0.14, 2.3, DARK, 0, 1.0, 0);
    // mudguards
    for (const sx of [-1, 1]) for (const z of [-wz, wz]) b.box(W + 0.14, 0.07, 1.1, steel, sx * gx, R + 0.62, z);
    // rear outriggers: legs folded down onto pads
    if (this.cls.outriggers) {
      for (const sx of [-1, 1]) {
        b.box(0.22, 0.2, 0.9, steel, sx * (gx - 0.1), 0.9, wz + 0.95 - 0.25);
        b.box(0.16, 0.95, 0.16, 0x3c4147, sx * (gx + 0.35), 0.5, wz + 0.95);
        b.box(0.62, 0.08, 0.62, 0x15171a, sx * (gx + 0.35), 0.04, wz + 0.95);
      }
    }
    b.box(0.3, 0.3, 0.3, steel, 0, 0.5, -wz - 0.6);                    // blade pivot lug
    u.add(b.build());
    // stub track loops so the shared drive code can run
    this.trackL = { update() {}, mesh: new THREE.Group() }; this.trackR = { update() {}, mesh: new THREE.Group() };
    // four tyres (they roll with the drive speed)
    const tyre = new Builder();
    tyre.cyl(R, R, W, 0x141516, 20, 0, 0, 0, 'x');
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; tyre.box(W + 0.02, 0.07, 0.16, 0x222427, 0, Math.sin(a) * (R - 0.01), Math.cos(a) * (R - 0.01), a, 0, 0); }   // tread blocks
    tyre.cyl(R * 0.58, R * 0.58, W + 0.04, 0x9a9ea3, 14, 0, 0, 0, 'x');
    tyre.cyl(R * 0.2, R * 0.2, W + 0.08, 0x55595f, 10, 0, 0, 0, 'x');
    const proto = tyre.build();
    this.wheels = [];
    for (const sx of [-1, 1]) for (const z of [-wz, wz]) {
      const w = proto.clone();
      w.position.set(sx * gx, R, z);
      u.add(w);
      this.wheels.push({ obj: w, side: sx, r: R });
    }
    this._buildBlade(-(wz + 0.55), 2 * g.footHW - 0.1);
  }

  _noBlade() {
    this.blade = new THREE.Group();            // keeps the rest of the code simple; it is never shown or used
    this.bladeW = 0;
    this.bladeCyl = new Cylinder3D(0.07, 0.04, 0.7);
    this.bladeCyl.visible = false;
  }

  _buildBlade(pivotZ = -1.5, width = 3.1) {
    this.bladeW = width;
    const blade = (this.blade = new THREE.Group());
    blade.position.set(0, 0.72, pivotZ);
    const b = new Builder();
    const half = width / 2 - 0.15;
    const arm = (x) => {
      b.box(0.17, 0.2, 1.4, STEEL, x, 0, -0.7);
      b.cyl(0.14, 0.14, 0.2, STEEL, 10, x, 0, 0, 'x');
    };
    arm(-half * 0.62); arm(half * 0.62);
    const col = this.livery.color;
    b.box(width, 0.72, 0.1, col, 0, -0.02, -1.44);                  // plate
    b.box(width, 0.08, 0.2, STEEL, 0, 0.38, -1.4);                  // top rail
    b.box(width, 0.07, 0.14, 0x777d84, 0, -0.38, -1.42);            // cutting edge
    b.box(0.1, 0.72, 0.38, col, -half, -0.02, -1.3); b.box(0.1, 0.72, 0.38, col, half, -0.02, -1.3); // end plates
    b.box(0.9, 0.4, 0.1, STEEL, 0, 0.1, -1.3);                      // centre brace
    blade.add(b.build());
    this.under.add(blade);
    this.bladeCyl = new Cylinder3D(0.07, 0.04, 0.7);
    this.under.add(this.bladeCyl);
  }

  _buildHouse(color, accent) {
    const g = this.geom, tz = g.tailZ, cw = g.cwK;
    const h = (this.house = new THREE.Group());
    h.name = 'house';
    h.position.y = 1.14;
    const b = new Builder();
    // deck plate: from the front of the cab area to just behind the counterweight
    const deckLen = tz + 1.9;
    b.box(3.0, 0.3, deckLen, STEEL, 0, 0.15, (tz - 1.9) / 2);
    // counterweight (rounded corners): sits against the back of the house
    const cwz = tz - 0.52, cwH = 1.15 * cw;
    b.box(2.5, cwH, 0.9, color, 0, 0.3 + cwH / 2, cwz);
    b.cyl(0.5, 0.5, cwH, color, 14, -1.0, 0.3 + cwH / 2, cwz - 0.05); b.cyl(0.5, 0.5, cwH, color, 14, 1.0, 0.3 + cwH / 2, cwz - 0.05);
    b.box(2.9, 0.18, 1.2, accent, 0, 0.3 + cwH + 0.1, cwz - 0.1);                 // cap
    b.box(2.7, 0.14, 0.06, 0x111111, 0, 0.55, tz - 0.02);                         // lower trim
    // hazard stripes on the rear
    for (let i = 0; i < 9; i++) b.box(0.12, 0.2, 0.02, i % 2 ? 0x15151a : 0xf0c400, -1.2 + i * 0.3, 0.3 + cwH * 0.74, tz, 0, 0, 0.5);
    // engine hood
    const hoodBack = tz - 1.2, hoodFront = -0.33, hoodLen = Math.max(0.8, hoodBack - hoodFront), hoodC = (hoodBack + hoodFront) / 2;
    b.box(2.85, 1.05, hoodLen, color, 0, 0.82, hoodC);
    b.box(2.6, 0.08, hoodLen - 0.25, DARK, 0, 1.38, hoodC);                        // vent plate
    const nVent = Math.max(2, Math.round((hoodLen - 0.3) / 0.22));
    for (let i = 0; i < nVent; i++) b.box(2.3, 0.025, 0.04, 0x08080a, 0, 1.43, hoodFront + 0.3 + i * 0.22);
    b.box(0.08, 0.5, hoodLen - 0.25, 0x15161a, -1.43, 0.82, hoodC);               // side grille L
    b.box(0.08, 0.5, hoodLen - 0.25, 0x15161a, 1.43, 0.82, hoodC);                // side grille R
    b.cyl(0.07, 0.07, 0.7, 0x151515, 10, 1.05, 1.72, -0.15);                      // exhaust
    b.cyl(0.1, 0.08, 0.05, 0x151515, 10, 1.05, 2.08, -0.15);
    b.cyl(0.05, 0.05, 0.34, 0x151515, 8, -1.1, 1.55, 0.15);                       // air intake
    // right side tank block
    b.box(0.9, 0.85, 1.75, color, 1.0, 0.72, -0.9);
    b.box(0.92, 0.06, 1.77, DARK, 1.0, 1.17, -0.9);
    b.box(0.4, 0.06, 0.4, 0x777d84, 1.2, 1.2, -1.4);                              // fuel cap plate
    b.cyl(0.07, 0.07, 0.04, 0xcccccc, 10, 1.2, 1.24, -1.4);
    // handrails
    const rail = (x, z0, z1, y = 1.55) => {
      b.rod(new THREE.Vector3(x, y, z0), new THREE.Vector3(x, y, z1), 0.022, 0xe0e0e0);
      b.rod(new THREE.Vector3(x, 1.17, z0), new THREE.Vector3(x, y, z0), 0.022, 0xe0e0e0);
      b.rod(new THREE.Vector3(x, 1.17, z1), new THREE.Vector3(x, y, z1), 0.022, 0xe0e0e0);
    };
    rail(1.3, -1.6, -0.2, 1.5);
    b.rod(new THREE.Vector3(-1.4, 1.58, hoodBack - 0.2), new THREE.Vector3(1.4, 1.58, hoodBack - 0.2), 0.02, 0xe0e0e0);
    // boom foot brackets and cylinder brackets
    const [px, py, pz] = g.boomPivot;
    b.box(0.1, 0.95, 0.6, STEEL, -0.33, py - 0.2, pz); b.box(0.1, 0.95, 0.6, STEEL, 0.33, py - 0.2, pz);
    b.cyl(0.13, 0.13, 0.78, LIGHTSTEEL, 12, 0, py, pz, 'x');
    for (const sx of [-1, 1]) {
      b.box(0.12, 0.3, 0.4, STEEL, sx * 0.5, py + g.boomCylBase[1] - 0.12, pz - g.boomCylBase[0]);
      b.cyl(0.07, 0.07, 0.2, LIGHTSTEEL, 10, sx * 0.5, py + g.boomCylBase[1], pz - g.boomCylBase[0], 'x');
    }
    // rear camera + tail lights
    b.box(0.22, 0.14, 0.12, BLACK, 0, 0.3 + cwH * 0.9, tz);
    b.box(0.18, 0.08, 0.04, 0xcc1111, -1.1, 0.7, tz, 0, 0, 0, 'emissive'); b.box(0.18, 0.08, 0.04, 0xcc1111, 1.1, 0.7, tz, 0, 0, 0, 'emissive');
    // toolbox on the left rear, steps
    b.box(0.5, 0.35, 0.8, STEEL, -1.4, 0.45, Math.min(1.5, tz - 1.1));
    b.box(0.4, 0.04, 0.3, 0x999999, -1.55, 0.05, -0.2);
    // brand panel stripes (accent) on the hood
    b.box(2.86, 0.14, hoodLen * 0.5, accent, 0, 0.55, hoodC);
    // cab riser for the tall-cab machines (long reach, mining)
    if (g.cabRise > 0) {
      const r = g.cabRise;
      for (const [x, z] of [[-1.55, -1.78], [-0.55, -1.78], [-1.55, -0.12], [-0.55, -0.12]]) b.box(0.1, r + 0.1, 0.1, STEEL, x, 0.3 + r / 2, z);
      b.box(1.1, 0.08, 0.08, STEEL, -1.05, 0.3 + r * 0.55, -1.78); b.box(1.1, 0.08, 0.08, STEEL, -1.05, 0.3 + r * 0.55, -0.12);
      b.box(0.08, 0.08, 1.7, STEEL, -1.55, 0.3 + r * 0.55, -0.95); b.box(0.08, 0.08, 1.7, STEEL, -0.55, 0.3 + r * 0.55, -0.95);
      b.rod(new THREE.Vector3(-1.55, 0.3, -1.78), new THREE.Vector3(-0.55, 0.3 + r * 0.55, -1.78), 0.03, STEEL);
      b.rod(new THREE.Vector3(-0.55, 0.3, -0.12), new THREE.Vector3(-1.55, 0.3 + r * 0.55, -0.12), 0.03, STEEL);
      b.box(1.2, 0.05, 1.85, DARK, -1.05, 0.3 + r + 0.02, -0.95);                  // cab floor plate
    }
    h.add(b.build());
    // cab (full cab or an open canopy on the mini)
    this.cab = buildCab(color, accent, { canopy: this.cls.cab === 'canopy' });
    this.cab.position.y = g.cabRise;
    h.add(this.cab);
    this.cabParts = this.cab.userData.parts;
    // beacon
    this.beacon = this.cabParts.beacon;
    // boom group sits in the house
    this.boom = new THREE.Group();
    this.boom.position.set(px, py, pz);
    h.add(this.boom);
    // boom cylinders (house frame)
    this.boomCyl = [new Cylinder3D(0.105, 0.06, 1.15), new Cylinder3D(0.105, 0.06, 1.15)];
    h.add(this.boomCyl[0], this.boomCyl[1]);
  }

  _buildBoomArm(color, accent) {
    const g = this.geom, kb = g.kb, ka = g.ka;
    const boom = this.boom;
    const b = new Builder();
    const Lb = g.boomLen;
    const sb = (pts) => pts.map(([u, v]) => [u * kb, v]);                      // stretch along the boom
    const sa = (pts) => pts.map(([u, v]) => [u < 0 ? u : u * ka, v]);          // stretch along the arm (the heel stays put)
    // boom beam: (u forward, v up) -> z = -u, y = v
    b.beam(sb([[-0.38, 0.44], [1.2, 0.95], [2.7, 1.5], [3.5, 1.42], [5.3, 0.55], [5.8, 0.36], [5.8, -0.36], [5.1, -0.24], [3.3, 0.72], [2.7, 0.92], [1.0, 0.3], [-0.38, -0.44]]), 0.46, color);
    // reinforcement plates
    b.beam(sb([[1.9, 0.75], [2.7, 1.52], [3.5, 1.44], [4.2, 1.1], [3.4, 0.62], [2.7, 0.94]]), 0.52, color);
    b.beam([[-0.2, 0.3], [0.6, 0.62], [0.9, 0.3], [0.2, -0.3]], 0.54, color);
    b.cyl(0.22, 0.22, 0.58, STEEL, 14, 0, 0, 0, 'x');                         // foot boss
    b.cyl(0.29, 0.29, 0.58, STEEL, 14, 0, 0, -Lb, 'x');                       // tip boss
    // boom cylinder rod brackets (hang below)
    const [ru, rv] = g.boomCylRod;
    for (const sx of [-1, 1]) {
      b.box(0.1, 0.5, 0.36, STEEL, sx * 0.33, rv + 0.18, -ru);
      b.cyl(0.07, 0.07, 0.14, LIGHTSTEEL, 10, sx * 0.45, rv, -ru, 'x');
    }
    // arm cylinder base bracket on top of boom
    const [au, av] = g.armCylBase;
    b.beam([[au - 0.35, 1.38], [au - 0.1, av + 0.12], [au + 0.15, av + 0.12], [au + 0.45, 1.36]], 0.14, STEEL);
    b.cyl(0.075, 0.075, 0.22, LIGHTSTEEL, 10, 0, av, -au, 'x');
    // hydraulic hoses along the boom
    b.rod(new THREE.Vector3(0.18, 1.3, -1.9), new THREE.Vector3(0.18, 1.55, -3.2 * kb), 0.03, 0x0c0c0e);
    b.rod(new THREE.Vector3(0.18, 1.55, -3.2 * kb), new THREE.Vector3(0.18, 0.5, -Lb), 0.03, 0x0c0c0e);
    b.rod(new THREE.Vector3(0.26, 1.28, -1.9), new THREE.Vector3(0.26, 1.52, -3.2 * kb), 0.025, 0x0c0c0e);
    b.rod(new THREE.Vector3(0.26, 1.52, -3.2 * kb), new THREE.Vector3(0.26, 0.48, -Lb), 0.025, 0x0c0c0e);
    // work light on boom
    b.box(0.18, 0.09, 0.1, DARK, -0.32, 1.45, -3.0 * kb);
    boom.add(b.build());
    this.boomLamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.06), new THREE.MeshBasicMaterial({ color: 0x555a5e }));
    this.boomLamp.position.set(-0.32, 1.45, -3.07 * kb);
    boom.add(this.boomLamp);
    // ---- arm
    const arm = (this.arm = new THREE.Group());
    arm.position.set(0, 0, -Lb);
    boom.add(arm);
    const ab = new Builder();
    ab.beam(sa([[-0.52, 0.34], [-0.15, 0.78], [0.5, 0.76], [1.3, 0.6], [2.95, 0.22], [2.95, -0.22], [1.3, -0.3], [0.1, -0.46], [-0.52, -0.2]]), 0.36, color);
    ab.beam(sa([[0.2, 0.5], [0.9, 0.66], [1.6, 0.5], [1.0, -0.2]]), 0.44, color);
    ab.cyl(0.29, 0.29, 0.44, STEEL, 14, 0, 0, 0, 'x');                         // heel boss
    ab.cyl(0.17, 0.17, 0.44, STEEL, 12, 0, g.A[1], -g.A[0], 'x');              // bucket pin boss
    // bucket cylinder base bracket
    ab.beam([[g.C[0] - 0.5, 0.55], [g.C[0] - 0.08, g.C[1] - 0.04], [g.C[0] + 0.1, g.C[1] - 0.04], [g.C[0] + 0.55, 0.45]], 0.12, STEEL);
    ab.cyl(0.07, 0.07, 0.2, LIGHTSTEEL, 10, 0, g.C[1], -g.C[0], 'x');
    // idler lug
    ab.beam([[g.L[0] - 0.22, 0.3], [g.L[0] - 0.05, g.L[1] + 0.12], [g.L[0] + 0.12, g.L[1] + 0.1], [g.L[0] + 0.3, 0.25]], 0.12, STEEL);
    ab.cyl(0.06, 0.06, 0.5, LIGHTSTEEL, 10, 0, g.L[1], -g.L[0], 'x');
    ab.cyl(0.07, 0.07, 0.12, LIGHTSTEEL, 10, 0, g.armCylRod[1], -g.armCylRod[0], 'x');
    arm.add(ab.build());
    // arm cylinder (in boom frame)
    this.armCyl = new Cylinder3D(0.12, 0.07, 1.6);
    boom.add(this.armCyl);
    // bucket cylinder + links (in arm frame)
    this.bucketCyl = new Cylinder3D(0.1, 0.06, 1.0);
    arm.add(this.bucketCyl);
    this.hLink = [new Link3D(0.07, 0.05), new Link3D(0.07, 0.05)];
    this.bone = [new Link3D(0.08, 0.05), new Link3D(0.08, 0.05)];
    arm.add(...this.hLink, ...this.bone);
    // bucket frame (rotates with the bucket cylinder) + quick coupler
    const bf = (this.bucketFrame = new THREE.Group());
    bf.position.set(0, g.A[1], -g.A[0]);
    arm.add(bf);
    const cb = new Builder();
    cb.cyl(0.17, 0.17, 0.5, STEEL, 12, 0, 0, 0, 'x');
    cb.box(0.4, 0.3, 0.34, 0x25282c, 0, -0.16, 0.0);                           // coupler body
    cb.box(0.46, 0.08, 0.12, accent, 0, -0.28, 0.1);
    bf.add(cb.build());
    this.toolMount = new THREE.Group();
    this.toolMount.position.set(0, 0, 0);
    bf.add(this.toolMount);
  }

  _buildLights() {
    this.spots = [];
    for (let i = 0; i < 2; i++) {
      const sp = new THREE.SpotLight(0xfff0d0, 0, 55, 0.5, 0.55, 1.4);
      sp.position.set(i ? -0.7 : -1.4, 2.15, -1.9);
      const tg = new THREE.Object3D();
      tg.position.set(i ? -0.2 : -1.9, 0.2, -18);
      this.house.add(sp, tg);
      sp.target = tg;
      this.spots.push(sp);
    }
    // undercarriage lamps are skipped; boom lamp + cab lamps glow with the "work" mode
  }

  // -------------------------------------------------------------- attachments
  setAttachment(att) {
    if (this.attachment) {
      this.toolMount.remove(this.attachment.mountGroup || this.attachment.group);
      this.attachment.detach && this.attachment.detach();
    }
    this.attachment = att;
    if (att) {
      att.machine = this;
      this.toolMount.add(att.mountGroup || att.group);
      att.attach && att.attach(this);
    }
  }

  // ------------------------------------------------------------- state helpers
  placeAt(x, z, yaw, terrain) {
    const s = this.s;
    s.x = x; s.z = z; s.yaw = yaw;
    this.groundPose(terrain, 1e6, true);
    this.syncRoot();
  }

  /** Sample the terrain under the tracks and compute y/pitch/roll. */
  groundPose(terrain, dt, snap = false) {
    const s = this.s, S = this.S;
    const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
    // local (lx, lz) -> world: x = lx*cy + lz*sy ; z = -lx*sy + lz*cy
    const gx = (this.geom.gauge / 2) * S, hl = (this.geom.trackLen / 2 + 0.3) * S;
    const pt = (lx, lz) => terrain.heightAt(s.x + lx * cy + lz * sy, s.z - lx * sy + lz * cy);
    const hFL = pt(-gx, -hl), hFR = pt(gx, -hl), hRL = pt(-gx, hl), hRR = pt(gx, hl);
    const hML = pt(-gx, 0), hMR = pt(gx, 0);
    const front = (hFL + hFR) * 0.5, rear = (hRL + hRR) * 0.5;
    const left = (hFL + hML + hRL) / 3, right = (hFR + hMR + hRR) / 3;
    const targetPitch = Math.atan2(front - rear, 2 * hl);
    const targetRoll = Math.atan2(right - left, 2 * gx);
    // tracks rest on the highest of the supports (rigid frame): bias towards max
    const avg = (hFL + hFR + hRL + hRR) * 0.25;
    const mx = Math.max(hFL, hFR, hRL, hRR, hML, hMR);
    const targetY = avg * 0.55 + mx * 0.45 - 0.02;
    if (snap) { s.y = targetY; s.pitch = targetPitch; s.roll = targetRoll; return; }
    const k = 1 - Math.exp(-14 * dt);
    s.y += (targetY - s.y) * k;
    s.pitch += (targetPitch - s.pitch) * k;
    s.roll += (targetRoll - s.roll) * k;
  }

  syncRoot() {
    const s = this.s;
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.set(s.pitch, s.yaw, s.roll, 'YXZ');
    this.root.updateMatrixWorld(true);
  }

  /** Update all joint transforms and hydraulic cylinder visuals from the state. */
  updateKinematics() {
    const s = this.s;
    this.house.rotation.y = s.swing;
    this.boom.rotation.x = s.boom;
    this.arm.rotation.x = s.arm;
    this.bucketFrame.rotation.x = s.bucket;
    if (this.hasBlade) this.blade.rotation.x = s.blade;
    const g = this.geom;
    const [px, py, pz] = g.boomPivot;
    // boom cylinders (house frame)
    const base = g.boomCylBase;
    rot2(s.boom, g.boomCylRod[0], g.boomCylRod[1], _a);
    for (let i = 0; i < 2; i++) {
      const x = i ? 0.5 : -0.5;
      this.boomCyl[i].set(_v.set(x, py + base[1], pz - base[0]), _v2.set(x, py + _a[1], pz - _a[0]));
    }
    // arm cylinder (boom frame)
    rot2(s.arm, g.armCylRod[0], g.armCylRod[1], _a);
    this.armCyl.set(_v.set(0, g.armCylBase[1], -g.armCylBase[0]), _v2.set(0, _a[1], -(g.boomLen + _a[0])));
    // bucket linkage (arm frame)
    const lk = solveLinkage(s.bucket, this.linkage, g);
    this.bucketCyl.set(_v.set(0, g.C[1], -g.C[0]), _v2.set(0, lk.J[1], -lk.J[0]));
    for (let i = 0; i < 2; i++) {
      const x = i ? 0.27 : -0.27;
      this.hLink[i].set(_v.set(x, g.L[1], -g.L[0]), _v2.set(x, lk.J[1], -lk.J[0]));
      this.bone[i].set(_v.set(x, lk.J[1], -lk.J[0]), _v2.set(x, lk.K[1], -lk.K[0]));
    }
    // blade lift cylinder (under frame): base fixed, rod on the blade arm
    if (this.hasBlade) {
      const bl = this.blade.position;
      rot2(s.blade, 1.0, -0.28, _a); // point on the blade arm, 1.0 m ahead, 0.28 below pivot in (fwd, up)
      this.bladeCyl.set(_v.set(0, 0.28, bl.z + 0.35), _v2.set(0, bl.y + _a[1], bl.z - _a[0]));
    }
  }

  // ----------------------------------------------------------------- main update
  /**
   * @param {number} dt
   * @param {object} ctl controls: boom,arm,bucket,swing,trackL,trackR,blade,aux1,aux2,activate, lever raw values
   * @param {object} ctx { terrain, blocked(x,z,yaw,machine) }
   */
  update(dt, ctl, ctx) {
    const s = this.s, cls = this.cls;
    this._ctl = ctl;
    const live = s.engineOn && !s.locked;
    const c = live ? ctl : ZERO_CTL;

    // ---- hydraulics demand / flow sharing
    const demand = Math.abs(c.boom) + Math.abs(c.arm) + Math.abs(c.bucket) + Math.abs(c.swing) * 0.7 + Math.abs(c.blade) * 0.4 +
      Math.abs(c.aux1) * 0.4 + Math.abs(c.aux2) * 0.4 + (c.activate ? 0.6 : 0);
    const flow = 1 / (1 + Math.max(0, demand - 1.3) * 0.28);
    s.flow = flow;
    const power = clamp(0.35 + 0.65 * cls.power, 0.4, 1.2);
    const resist = 1 - 0.88 * clamp(s.resist, 0, 1);
    const spd = cls.joint * flow * resist;
    // ---- joint velocities (rad/s)
    const tBoom = c.boom * (c.boom > 0 ? SPD.boomUp : SPD.boomDown) * spd;
    const tArm = c.arm * SPD.arm * spd;
    const tBucket = c.bucket * SPD.bucket * spd;
    const tSwing = -c.swing * SPD.swing * cls.swing * (0.35 + 0.65 * flow) * (1 - 0.5 * clamp(s.resist, 0, 1));
    const tBlade = this.hasBlade ? c.blade * SPD.blade : 0;
    const acc = 7;
    s.vBoom = approach(s.vBoom, tBoom, acc * dt * 0.45);
    s.vArm = approach(s.vArm, tArm, acc * dt * 0.7);
    s.vBucket = approach(s.vBucket, tBucket, acc * dt * 0.9);
    s.vSwing = approach(s.vSwing, tSwing, (Math.abs(tSwing) > Math.abs(s.vSwing) ? 1.3 : 2.2) * dt * cls.swing);
    s.vBlade = approach(s.vBlade, tBlade, 3 * dt);
    const prev = { boom: s.boom, arm: s.arm, bucket: s.bucket, swing: s.swing, blade: s.blade };
    s.boom = clamp(s.boom + s.vBoom * dt, G.boomMin, G.boomMax);
    s.arm = clamp(s.arm + s.vArm * dt, G.armMin, G.armMax);
    s.bucket = clamp(s.bucket + s.vBucket * dt, G.bucketMin, G.bucketMax);
    s.swing = wrapAngle(s.swing + s.vSwing * dt);
    s.blade = this.hasBlade ? clamp(s.blade + s.vBlade * dt, -0.55, 0.55) : 0.35;
    if (s.boom <= G.boomMin || s.boom >= G.boomMax) s.vBoom = 0;
    if (s.arm <= G.armMin || s.arm >= G.armMax) s.vArm = 0;
    if (s.bucket <= G.bucketMin || s.bucket >= G.bucketMax) s.vBucket = 0;
    if (s.blade <= -0.55 || s.blade >= 0.55) s.vBlade = 0;

    // ---- travel
    const vmax = cls.travel * (s.travelHi ? 1 : 0.55);
    const slopeLimit = 0.7;
    const tL = c.trackL * vmax, tR = c.trackR * vmax;
    const trAcc = 2.6 * dt;
    s.vL = approach(s.vL, tL, trAcc);
    s.vR = approach(s.vR, tR, trAcc);
    let v = (s.vL + s.vR) * 0.5;
    let om = (s.vR - s.vL) / (this.geom.gauge * this.S);
    // climbing slows the machine; too steep stops it
    const uphill = Math.sin(s.pitch) * Math.sign(v);
    let slope = 1;
    if (uphill > 0) slope = 1 - 0.75 * clamp(uphill / 0.62, 0, 1);
    if (uphill > slopeLimit * 0.82) slope = 0;
    if (uphill < -0.66) slope = 0;          // will not drive off a cliff
    s.slip = 1 - slope;
    v *= slope;
    if (Math.abs(v) > 1e-4 || Math.abs(om) > 1e-4) {
      let yaw = s.yaw + om * dt;
      let nx = s.x - Math.sin(yaw) * v * dt, nz = s.z - Math.cos(yaw) * v * dt;
      const blocked = ctx && ctx.blocked, hf = ctx && ctx.terrain;
      // side slope the machine would sit on: it never drives into a lateral slope steeper than ~32 deg (it would tip over)
      const side = (x, z, yw) => {
        const hw = (this.geom.gauge * 0.5 + 0.35) * this.S, cx = Math.cos(yw), cz = -Math.sin(yw);
        return Math.abs(hf.heightAt(x + cx * hw, z + cz * hw) - hf.heightAt(x - cx * hw, z - cz * hw)) / (2 * hw);
      };
      const sideNow = hf ? side(s.x, s.z, s.yaw) : 0;
      const hit = (x, z, yw) => (blocked && blocked(x, z, yw, this)) || (hf && side(x, z, yw) > 0.62 && side(x, z, yw) > sideNow);
      if (hit(nx, nz, yaw)) {
        if (hf && !(blocked && blocked(nx, nz, yaw, this))) s.slip = 1;   // stopped by the side slope alone -> "TOO STEEP"
        // try rotation only, then translation only
        if (!hit(s.x, s.z, yaw)) { nx = s.x; nz = s.z; }
        else if (!hit(nx, nz, s.yaw)) { yaw = s.yaw; }
        else { nx = s.x; nz = s.z; yaw = s.yaw; v = 0; s.vL *= 0.3; s.vR *= 0.3; }
        s.blocked = 0.25;
      }
      s.x = nx; s.z = nz; s.yaw = wrapAngle(yaw);
    }
    s.blocked = Math.max(0, s.blocked - dt);
    s.speed = v;
    // pads + wheels
    const dL = (s.vL * slope * dt) / this.S, dR = (s.vR * slope * dt) / this.S;
    this.trackL.update(dL);
    this.trackR.update(dR);
    for (const w of this.wheels) w.obj.rotation.x += ((w.side < 0 ? dL : dR) / w.r) * -1;

    if (ctx && ctx.terrain) this.groundPose(ctx.terrain, dt);
    s.tilt = Math.max(Math.abs(s.pitch), Math.abs(s.roll)) / DEG;

    // ---- engine
    const driving = (Math.abs(s.vL) + Math.abs(s.vR)) / (2 * Math.max(0.01, cls.travel));
    const load = clamp(demand * 0.5 + driving * 0.6 + s.resist * 0.5 + (c.activate ? 0.4 : 0), 0, 1);
    s.load = damp(s.load, load, 4, dt);
    const targetRpm = s.engineOn ? 880 + 1250 * clamp(0.12 + load * 1.1, 0, 1) : 0;
    s.rpm = damp(s.rpm, targetRpm, targetRpm > s.rpm ? 3.5 : 1.8, dt);
    if (s.engineOn) {
      s.hours += dt / 3600;
      s.fuel = Math.max(0, s.fuel - dt * (0.00004 + s.load * 0.00019));   // ~3 h of mixed work per tank
      if (s.fuel <= 0) { s.engineOn = false; s.outOfFuel = true; }
    }

    // ---- apply transforms
    this.updateKinematics();
    this.syncRoot();
    this._animateCab(dt, c);
    // tools that must ride on the ground (pallet forks): the ground lifts the boom instead of letting the tines sink in
    if (ctx && ctx.toolPen && this.attachment && this.attachment.groundBlock) this._floatOnGround(ctx);
    // joint collision hook (optional): world may veto and revert
    if (ctx && ctx.jointBlocked && ctx.jointBlocked(this)) {
      const want = { boom: s.boom, arm: s.arm, bucket: s.bucket, swing: s.swing, blade: s.blade };
      const wantV = { boom: s.vBoom, arm: s.vArm, bucket: s.vBucket, swing: s.vSwing };
      s.boom = prev.boom; s.arm = prev.arm; s.bucket = prev.bucket; s.swing = prev.swing; s.blade = prev.blade;
      s.vBoom = s.vArm = s.vBucket = s.vSwing = 0;
      this.updateKinematics();
      this.syncRoot();
      // take the joints back one at a time so the operator can still slide along whatever is in the way
      for (const j of ['swing', 'arm', 'bucket', 'boom']) {
        if (want[j] === prev[j]) continue;
        s[j] = want[j];
        this.updateKinematics();
        this.syncRoot();
        if (ctx.jointBlocked(this)) { s[j] = prev[j]; this.updateKinematics(); this.syncRoot(); }
        else s['v' + j[0].toUpperCase() + j.slice(1)] = wantV[j];
      }
    }
    const att = this.attachment;
    if (att) {
      // the adapter (tilt / rotate) takes the aux levers it needs; the tool sees the rest plus an activate "press" edge
      const tc = this._tc || (this._tc = {});
      Object.assign(tc, c);
      const edge = !!c.activate && !this._actPrev;
      this._actPrev = !!c.activate;
      tc.press = edge;
      const ad = att.adapter;
      if (ad) {
        ad.update(dt, c);
        if (ad.canTilt) tc.aux1 = 0;
        if (ad.canRotate) tc.aux2 = 0;
      }
      att.update(dt, tc, this, ctx);
    }
  }

  _floatOnGround(ctx) {
    const s = this.s, pen = this._fpArr || (this._fpArr = []);
    const P = this._fpV || (this._fpV = new THREE.Vector3()), O = this._fpO || (this._fpO = new THREE.Vector3());
    for (let it = 0; it < 3; it++) {
      const pts = ctx.toolPen(this, pen);
      if (!pts) return;
      let worst = 0, wi = -1;
      for (let i = 0; i < pts.length; i++) if (pts[i] > worst) { worst = pts[i]; wi = i; }
      if (worst < 0.012 || s.boom >= G.boomMax - 1e-4) return;
      // a point at horizontal distance R from the boom pivot rises by about R * dBoom
      const p = this.attachment.collisionPoints[wi];
      P.set(p[0], p[1], p[2]).applyMatrix4(this.attachment.group.matrixWorld);
      this.boom.getWorldPosition(O);
      const R = Math.max(2, Math.hypot(P.x - O.x, P.z - O.z));
      s.boom = Math.min(G.boomMax, s.boom + Math.min(0.06, worst / R));
      s.vBoom = Math.max(s.vBoom, 0);
      this.updateKinematics();
      this.syncRoot();
    }
  }

  _animateCab(dt, c) {
    const p = this.cabParts, L = this._lever;
    // raw lever positions provided by the input layer, else derive from function axes
    const raw = c.raw || null;
    const lx = raw ? raw.lx : c.swing, ly = raw ? raw.ly : c.arm;
    const rx = raw ? raw.rx : c.bucket, ry = raw ? raw.ry : -c.boom;
    L.lx = damp(L.lx, lx, 18, dt); L.ly = damp(L.ly, ly, 18, dt); L.rx = damp(L.rx, rx, 18, dt); L.ry = damp(L.ry, ry, 18, dt);
    L.tl = damp(L.tl, c.trackL, 14, dt); L.tr = damp(L.tr, c.trackR, 14, dt);
    p.joyL.rotation.set(-L.ly * 0.42, 0, -L.lx * 0.42);
    p.joyR.rotation.set(-L.ry * 0.42, 0, -L.rx * 0.42);
    p.levL.rotation.x = -L.tl * 0.45; p.levR.rotation.x = -L.tr * 0.45;
    // pilot lock lever: down = unlocked
    const lockT = this.s.locked || !this.s.engineOn ? 0 : -1.25;
    p.lock.rotation.x = damp(p.lock.rotation.x, lockT, 6, dt);
    // wipers
    const w = p.wiper;
    if (this.s.wipers) { this._wp = (this._wp || 0) + dt * 2.6; w.rotation.y = Math.sin(this._wp) * 0.9 - 0.1; }
    else w.rotation.y = damp(w.rotation.y, -1.15, 6, dt);
    // beacon
    p.beacon.visible = this.s.beacon;
    if (this.s.beacon) p.beacon.rotation.y += dt * 6;
    // lights
    const mode = this.s.lights;
    const on = mode >= 1;
    const work = mode >= 2;
    const night = this._night || 0;
    this.spots[0].intensity = on ? 90 : 0;
    this.spots[1].intensity = work ? 90 : 0;
    p.lamps[0].material.color.setHex(on ? 0xfff2c4 : 0x555a5e);
    p.lamps[1].material.color.setHex(work ? 0xfff2c4 : 0x555a5e);
    this.boomLamp.material.color.setHex(work ? 0xfff2c4 : 0x555a5e);
  }

  updateMonitor(dt, info) {
    this._monT -= dt;
    if (this._monT > 0) return;
    this._monT = 0.2;
    const s = this.s;
    drawMonitor(this.cabParts, {
      name: this.cls.name.toUpperCase(),
      clock: info.clock || '--:--',
      rpm: s.rpm, fuel: s.fuel, load: s.load, bucket: info.bucketFill || 0,
      attachment: info.attachment || '', depth: info.depth || 0, tilt: s.tilt, speed: Math.abs(s.speed) * 3.6,
      warn: info.warn || '',
    });
  }

  // ----------------------------------------------------------------- queries
  getEyeWorld(out) { return this.eye.getWorldPosition(out); }
  /** Cutting edge / tool frame helpers use bucketFrame.matrixWorld directly. */
  get machineUp() { return _v.set(0, 1, 0).applyQuaternion(this.root.quaternion); }

  /** Visit collider definitions: cb(index, cx,cy,cz, axes[9], hx,hy,hz) in world space. Def: [group, cx,cy,cz, hx,hy,hz, rotX?] */
  forEachCollider(cb, defs = this.colliderDefs, base = 0) {
    const M = new THREE.Matrix4(), L = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < defs.length; i++) {
      const [grp, cx, cy, cz, hx, hy, hz, rx = 0] = defs[i];
      e.set(rx, 0, 0); q.setFromEuler(e);
      L.compose(pos.set(cx, cy, cz), q, one);
      M.multiplyMatrices(grp.matrixWorld, L);
      const el = M.elements;
      const sx = Math.hypot(el[0], el[1], el[2]), sy = Math.hypot(el[4], el[5], el[6]), sz = Math.hypot(el[8], el[9], el[10]);
      cb(base + i, el[12], el[13], el[14],
        el[0] / sx, el[1] / sx, el[2] / sx, el[4] / sy, el[5] / sy, el[6] / sy, el[8] / sz, el[9] / sz, el[10] / sz,
        hx * sx, hy * sy, hz * sz);
    }
  }

  dispose() {
    this.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
}

const ZERO_CTL = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, raw: null };
export { ZERO_CTL };
