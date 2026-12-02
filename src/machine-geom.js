// Kinematic constants for the standard (20 t class) excavator, in metres / radians.
// Planar conventions: (u,v) = (forward, up). Groups rotate about +X; positive = counter-clockwise seen from the right.
import { DEG } from './util.js';

export const G = {
  // house-local position of the boom foot pin
  boomPivot: [0, 0.85, -1.45],
  boomLen: 5.7,
  boomMin: -50 * DEG, boomMax: 65 * DEG,
  boomCylBase: [0.30, -0.50],  // (fwd, up) relative to the boom pivot, fixed in the house
  boomCylRod: [2.4, 0.5],      // (u,v) in boom frame
  armLen: 2.95,
  armMin: -130 * DEG, armMax: 5 * DEG,
  armCylBase: [2.95, 1.95],    // (u,v) in boom frame
  armCylRod: [-0.30, 0.62],    // (s,t) in arm frame
  bucketMin: -110 * DEG, bucketMax: 60 * DEG,
  // four-bar bucket linkage in arm frame (s,t)
  A: [2.95, 0],                // bucket pin
  L: [2.416, 0.274],           // idler (H-link) lug on the arm
  hL: 0.875,
  Kb: [0.152, 0.125],          // bone-link lug in bucket frame, relative to the bucket pin
  bL: 1.051,
  C: [1.377, 1.134],           // bucket cylinder base on the arm
  eye: [-1.05, 1.5, -0.52],    // operator eye (house-local)
  gauge: 2.6,                  // track centre-to-centre
  trackLen: 3.7,               // sprocket-to-idler centre distance
};

export function rot2(a, u, v, out) {
  const c = Math.cos(a), s = Math.sin(a);
  out[0] = u * c - v * s; out[1] = u * s + v * c;
  return out;
}

const _t = [0, 0];
/** Solve the bucket four-bar. Returns J (cylinder rod/H-link/bone junction) and K (bone lug) in arm frame. */
export function solveLinkage(kappa, out = { J: [0, 0], K: [0, 0] }, g = G) {
  rot2(kappa, G.Kb[0], G.Kb[1], _t);
  const Kx = g.A[0] + _t[0], Ky = g.A[1] + _t[1];
  const dx = Kx - g.L[0], dy = Ky - g.L[1];
  let d = Math.hypot(dx, dy);
  if (d < 1e-6) d = 1e-6;
  const a = (G.hL * G.hL - G.bL * G.bL + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, G.hL * G.hL - a * a));
  const ex = dx / d, ey = dy / d;
  out.J[0] = g.L[0] + a * ex - h * ey;
  out.J[1] = g.L[1] + a * ey + h * ex;
  out.K[0] = Kx; out.K[1] = Ky;
  return out;
}

/**
 * The roster. Everything is expressed relative to the 20 t model: `scale` is the overall size, the *K factors stretch the
 * boom / arm / undercarriage, `tailZ` is how far the counterweight sticks out behind the swing centre (model units).
 */
export const MACHINES = {
  mini: {
    id: 'mini', name: 'Mini 1.8 t', family: 'Mini', tonnes: 1.8, icon: 'mini',
    blurb: 'Zero-tail micro digger with an open canopy and rubber tracks. Gets into gardens and between buildings.',
    scale: 0.46, travel: 0.95, joint: 1.45, swing: 1.6, power: 0.3, mass: 1.8,
    boomK: 0.92, armK: 0.86, gaugeK: 0.78, trackLenK: 0.8, padW: 0.4, tailZ: 1.55, cwK: 0.8, cab: 'canopy', cabRise: 0, under: 'tracks', rubber: true, blade: true, outriggers: false,
  },
  compact: {
    id: 'compact', name: 'Compact 3.5 t', family: 'Compact', tonnes: 3.5, icon: 'compact',
    blurb: 'Nimble mini-excavator. Fast hydraulics, small bucket, fits anywhere.',
    scale: 0.62, travel: 1.15, joint: 1.3, swing: 1.3, power: 0.55, mass: 3.5,
    boomK: 0.96, armK: 0.92, gaugeK: 0.85, trackLenK: 0.9, padW: 0.5, tailZ: 1.95, cwK: 0.9, cab: 'cab', cabRise: 0, under: 'tracks', rubber: true, blade: true, outriggers: false,
  },
  midi: {
    id: 'midi', name: 'Midi 8 t', family: 'Midi', tonnes: 8, icon: 'midi',
    blurb: 'The builders\' favourite: steel tracks, dozer blade, plenty of reach for house foundations and drains.',
    scale: 0.78, travel: 1.3, joint: 1.12, swing: 1.12, power: 0.78, mass: 8,
    boomK: 1.0, armK: 0.96, gaugeK: 0.92, trackLenK: 0.95, padW: 0.55, tailZ: 2.25, cwK: 1.0, cab: 'cab', cabRise: 0, under: 'tracks', rubber: false, blade: true, outriggers: false,
  },
  wheeled: {
    id: 'wheeled', name: 'Wheeled 14 t', family: 'Wheeled', tonnes: 14, icon: 'wheeled',
    blurb: 'Rubber-tyred road digger with a dozer blade and rear outriggers. Quick on tarmac, great for utility work.',
    scale: 0.9, travel: 3.6, joint: 1.0, swing: 1.0, power: 0.85, mass: 14,
    boomK: 1.0, armK: 0.94, gaugeK: 0.86, trackLenK: 0.95, padW: 0.5, tailZ: 2.45, cwK: 1.0, cab: 'cab', cabRise: 0, under: 'wheels', rubber: true, blade: true, outriggers: true,
  },
  standard: {
    id: 'standard', name: 'Standard 20 t', family: 'Standard', tonnes: 20, icon: 'standard',
    blurb: 'The all-rounder. Balanced speed, reach and breakout force.',
    scale: 1.0, travel: 1.5, joint: 1.0, swing: 1.0, power: 1.0, mass: 20,
    boomK: 1.0, armK: 1.0, gaugeK: 1.0, trackLenK: 1.0, padW: 0.6, tailZ: 2.62, cwK: 1.0, cab: 'cab', cabRise: 0, under: 'tracks', rubber: false, blade: true, outriggers: false,
  },
  longreach: {
    id: 'longreach', name: 'Long reach 24 t', family: 'Long reach', tonnes: 24, icon: 'longreach',
    blurb: 'Elevated cab and a very long boom and arm for dredging ditches, river banks and deep shafts. Light bucket.',
    scale: 1.05, travel: 1.25, joint: 0.85, swing: 0.9, power: 0.72, mass: 24,
    boomK: 1.4, armK: 1.85, gaugeK: 1.1, trackLenK: 1.15, padW: 0.62, tailZ: 2.9, cwK: 1.3, cab: 'cab', cabRise: 0.75, under: 'tracks', rubber: false, blade: false, outriggers: false,
  },
  heavy: {
    id: 'heavy', name: 'Heavy 36 t', family: 'Heavy', tonnes: 36, icon: 'heavy',
    blurb: 'Big iron. Huge reach and bucket, slower to respond, loves rock.',
    scale: 1.28, travel: 1.35, joint: 0.82, swing: 0.8, power: 1.5, mass: 36,
    boomK: 1.0, armK: 1.0, gaugeK: 1.0, trackLenK: 1.0, padW: 0.7, tailZ: 2.7, cwK: 1.1, cab: 'cab', cabRise: 0, under: 'tracks', rubber: false, blade: true, outriggers: false,
  },
  mining: {
    id: 'mining', name: 'Mining 75 t', family: 'Mining', tonnes: 75, icon: 'mining',
    blurb: 'A quarry monster on a tall cab riser. Enormous bite, huge reach, and it moves like a building.',
    scale: 1.62, travel: 1.05, joint: 0.66, swing: 0.62, power: 2.3, mass: 75,
    boomK: 1.1, armK: 1.12, gaugeK: 1.15, trackLenK: 1.2, padW: 0.85, tailZ: 2.95, cwK: 1.25, cab: 'cab', cabRise: 0.55, under: 'tracks', rubber: false, blade: false, outriggers: false,
  },
};
export const MACHINE_ORDER = ['mini', 'compact', 'midi', 'wheeled', 'standard', 'longreach', 'heavy', 'mining'];

/** Per-machine kinematic constants: the base 20 t numbers with the boom / arm / undercarriage factors applied. */
export function makeGeom(cls) {
  const kb = cls.boomK ?? 1, ka = cls.armK ?? 1;
  const g = { ...G };
  g.kb = kb; g.ka = ka;
  g.boomLen = G.boomLen * kb;
  g.boomCylRod = [G.boomCylRod[0] * kb, G.boomCylRod[1]];
  g.armLen = G.armLen * ka;
  g.armCylBase = [G.armCylBase[0] * kb, G.armCylBase[1]];
  g.A = [G.A[0] * ka, G.A[1]];
  g.L = [G.L[0] + G.A[0] * (ka - 1), G.L[1]];          // the idler lug keeps its distance behind the bucket pin
  g.C = [G.C[0] * ka, G.C[1]];
  g.eye = [G.eye[0], G.eye[1] + (cls.cabRise || 0), G.eye[2]];
  g.gauge = G.gauge * (cls.gaugeK ?? 1);
  g.trackLen = G.trackLen * (cls.trackLenK ?? 1);
  g.padW = cls.padW ?? 0.6;
  g.tailZ = cls.tailZ ?? 2.62;
  g.cwK = cls.cwK ?? 1;
  g.cabRise = cls.cabRise || 0;
  // collision footprints (model units): half width / half length of the undercarriage and of the house
  g.footHW = g.gauge / 2 + g.padW / 2 + 0.1;
  g.footHL = g.trackLen / 2 + 0.55;
  g.houseHW = 1.5;
  g.houseFront = -1.9; g.houseRear = g.tailZ + 0.02;
  return g;
}

/** Planar forward kinematics of the bucket tooth tip (u forward, v up) from the house pivot, for stats and reach checks. */
export function reachStats(cls) {
  const g = makeGeom(cls), tmp = [0, 0];
  const S = cls.scale;
  let maxReach = 0, maxDepth = 0, maxHeight = 0;
  const pu = -g.boomPivot[2], pv = g.boomPivot[1] + 1.14;           // boom foot relative to the ground line under the swing centre
  for (let boom = g.boomMin; boom <= g.boomMax + 1e-6; boom += 0.1) {
    for (let arm = g.armMin; arm <= g.armMax + 1e-6; arm += 0.1) {
      // boom tip, arm tip, then a tooth 1.15 m from the pin pointing down relative to the arm (bucket at mid curl)
      rot2(boom, g.boomLen, 0, tmp); const bu = pu + tmp[0], bv = pv + tmp[1];
      rot2(boom + arm, g.A[0], g.A[1], tmp); const au = bu + tmp[0], av = bv + tmp[1];
      for (const bk of [-1.2, -0.6, 0.2]) {
        rot2(boom + arm + bk, 0.1, -1.15, tmp); const tu = au + tmp[0], tv = av + tmp[1];
        if (tv > 0.05 - 0.0 && tv < 0.25) maxReach = Math.max(maxReach, tu);   // reach at ground level
        maxDepth = Math.min(maxDepth, tv);
        maxHeight = Math.max(maxHeight, tv);
      }
    }
  }
  return { reach: +(maxReach * S).toFixed(1), depth: +(-maxDepth * S).toFixed(1), height: +(maxHeight * S).toFixed(1) };
}

export const LIVERIES = [
  { id: 'yellow', name: 'Construction yellow', color: 0xf2b705, accent: 0x222426 },
  { id: 'orange', name: 'Safety orange', color: 0xe8601c, accent: 0x222426 },
  { id: 'red', name: 'Fire red', color: 0xc22b26, accent: 0x222426 },
  { id: 'blue', name: 'Ocean blue', color: 0x1f6fb5, accent: 0xe8e8e8 },
  { id: 'green', name: 'Forest green', color: 0x2f7d3a, accent: 0xe8e8e8 },
  { id: 'white', name: 'Contractor white', color: 0xe9ebed, accent: 0x2a6fc4 },
  { id: 'grey', name: 'Slate grey', color: 0x6c7580, accent: 0xf2b705 },
  { id: 'black', name: 'Night black', color: 0x1e2124, accent: 0xf2b705 },
];
