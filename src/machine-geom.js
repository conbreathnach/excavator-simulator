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
export function solveLinkage(kappa, out = { J: [0, 0], K: [0, 0] }) {
  rot2(kappa, G.Kb[0], G.Kb[1], _t);
  const Kx = G.A[0] + _t[0], Ky = G.A[1] + _t[1];
  const dx = Kx - G.L[0], dy = Ky - G.L[1];
  let d = Math.hypot(dx, dy);
  if (d < 1e-6) d = 1e-6;
  const a = (G.hL * G.hL - G.bL * G.bL + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, G.hL * G.hL - a * a));
  const ex = dx / d, ey = dy / d;
  out.J[0] = G.L[0] + a * ex - h * ey;
  out.J[1] = G.L[1] + a * ey + h * ex;
  out.K[0] = Kx; out.K[1] = Ky;
  return out;
}

export const MACHINES = {
  compact: {
    id: 'compact', name: 'Compact 3.5 t', blurb: 'Nimble mini-excavator. Fast hydraulics, small bucket, fits anywhere.',
    scale: 0.62, travel: 1.15, joint: 1.3, swing: 1.3, power: 0.55, mass: 3.5, tail: 0.0, pad: 0.42,
  },
  standard: {
    id: 'standard', name: 'Standard 20 t', blurb: 'The all-rounder. Balanced speed, reach and breakout force.',
    scale: 1.0, travel: 1.5, joint: 1.0, swing: 1.0, power: 1.0, mass: 20, tail: 1.0, pad: 0.6,
  },
  heavy: {
    id: 'heavy', name: 'Heavy 36 t', blurb: 'Big iron. Huge reach and bucket, slower to respond, loves rock.',
    scale: 1.28, travel: 1.35, joint: 0.82, swing: 0.8, power: 1.5, mass: 36, tail: 1.0, pad: 0.8,
  },
};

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
