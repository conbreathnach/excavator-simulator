// Operator cab: shell, glass, seat, consoles, joysticks, travel levers/pedals, monitor and wipers.
import * as THREE from 'three';
import { Builder, SHARED } from './gfx.js';
import { G } from './machine-geom.js';

const DARK = 0x5c636c, DARKER = 0x3d434a, GREY = 0x808892, LIGHT = 0x8b9299, RUBBER = 0x111214;

function joystick() {
  const g = new THREE.Group();
  const b = new Builder();
  b.cyl(0.055, 0.075, 0.07, RUBBER, 12, 0, 0.035, 0);       // boot
  b.cyl(0.018, 0.022, 0.2, 0x2d3033, 8, 0, 0.17, 0);         // shaft
  b.box(0.065, 0.13, 0.055, 0x16171a, 0, 0.3, 0.004);        // grip
  b.box(0.05, 0.05, 0.04, 0x1d1f22, 0, 0.375, 0.002);        // grip top
  b.cyl(0.011, 0.011, 0.02, 0xd8332c, 8, -0.018, 0.345, -0.03, 'z');
  b.cyl(0.011, 0.011, 0.02, 0xf2b705, 8, 0.018, 0.345, -0.03, 'z');
  b.box(0.012, 0.045, 0.016, 0x4a4f55, 0, 0.30, -0.04);       // thumb roller
  g.add(b.build());
  return g;
}

function travelLever() {
  const g = new THREE.Group();
  const b = new Builder();
  b.cyl(0.02, 0.026, 0.46, 0x2d3033, 8, 0, 0.23, 0);
  b.box(0.1, 0.05, 0.075, RUBBER, 0, 0.47, 0);
  b.box(0.13, 0.025, 0.2, 0x303438, 0, 0.0, -0.05);          // pedal plate
  g.add(b.build());
  return g;
}

export function buildCab(color = 0xf2b705, accent = 0x222426, opts = {}) {
  const canopy = !!opts.canopy;
  const root = new THREE.Group();
  root.name = 'cab';
  const b = new Builder();
  const x0 = -1.58, x1 = -0.52, zf = -1.82, zr = -0.07, yb = 0.34, yt = 2.04;
  const cx = (x0 + x1) / 2, cz = (zf + zr) / 2;
  // floor + mat
  b.box(1.12, 0.07, 1.8, DARKER, cx, 0.31, cz);
  b.box(1.0, 0.012, 1.55, 0x0e0f10, cx, 0.352, cz);
  // roof (body colour) and headliner
  // the front half of the roof is a glass skylight so the operator can follow a raised boom; only the rear half is solid
  b.box(1.2, 0.07, 0.82, color, cx, 2.07, -0.48);
  b.box(1.1, 0.02, 0.74, GREY, cx, 2.02, -0.48);
  b.box(1.1, 0.05, 0.07, DARK, cx, 2.045, -0.92);                    // cross member between roof and skylight
  b.box(1.2, 0.05, 0.32, color, cx, 2.05, -1.84, -0.13, 0, 0);   // visor
  // pillars
  const P = (x, z, h = yt - yb, w = 0.06, d = 0.06, col = DARK) => b.box(w, h, d, col, x, yb + h / 2, z);
  P(x0, zf, 1.72, 0.07, 0.07); P(x1, zf, 1.72, 0.07, 0.07);                  // A
  P(x0, zr, 1.72, 0.07, 0.07); P(x1, zr, 1.72, 0.07, 0.07);                  // C
  P(x1, -0.95, 1.72, 0.05, 0.05);                                            // right B
  P(x0, -1.35, 1.72, 0.05, 0.05); P(x0, -0.5, 1.72, 0.05, 0.05);             // door frame
  // rails
  b.box(x1 - x0, 0.06, 0.06, DARK, cx, yt - 0.02, zf);                        // front header
  b.box(x1 - x0, 0.07, 0.07, DARK, cx, yb + 0.08, zf);                        // front sill
  b.box(0.06, 0.06, zr - zf, DARK, x0, yt - 0.02, cz); b.box(0.06, 0.06, zr - zf, DARK, x1, yt - 0.02, cz);
  b.box(0.06, 0.07, zr - zf, DARK, x0, 0.74, cz); b.box(0.06, 0.07, zr - zf, DARK, x1, 0.74, cz);   // beltlines
  // lower side panels + rear wall
  if (!canopy) {
    b.box(0.05, 0.42, zr - zf, color, x0, 0.55, cz); b.box(0.05, 0.42, zr - zf, color, x1, 0.55, cz);
    b.box(x1 - x0, 0.7, 0.05, color, cx, 0.7, zr);
  } else {
    // open ROPS canopy: just low sills and a rear guard
    b.box(0.05, 0.2, zr - zf, color, x0, 0.45, cz); b.box(0.05, 0.2, zr - zf, color, x1, 0.45, cz);
    b.box(x1 - x0, 0.3, 0.05, color, cx, 0.5, zr);
  }
  b.box(x1 - x0, 0.06, 0.06, DARK, cx, yt - 0.02, zr);
  // door handle + hinge, mirrors
  b.box(0.04, 0.03, 0.14, 0x9aa0a6, x0 - 0.04, 1.0, -0.62);
  b.rod(new THREE.Vector3(x0, 1.7, zf + 0.04), new THREE.Vector3(x0 - 0.32, 1.95, zf - 0.08), 0.012, DARK);
  b.box(0.04, 0.22, 0.12, DARKER, x0 - 0.34, 1.9, zf - 0.08);
  b.rod(new THREE.Vector3(x1, 1.7, zf + 0.04), new THREE.Vector3(x1 + 0.3, 1.95, zf - 0.1), 0.012, DARK);
  b.box(0.04, 0.22, 0.12, DARKER, x1 + 0.32, 1.9, zf - 0.1);
  // roof work lights + beacon base
  b.box(0.24, 0.04, 0.12, DARK, x0 + 0.2, 2.12, -1.9); b.box(0.24, 0.04, 0.12, DARK, x1 - 0.2, 2.12, -1.9);
  b.cyl(0.09, 0.1, 0.05, DARK, 10, cx, 2.12, -0.2);
  // interior: seat
  b.box(0.5, 0.1, 0.5, 0x2a2d31, -1.05, 0.66, -0.5);
  b.box(0.14, 0.28, 0.3, DARKER, -1.05, 0.48, -0.5);
  b.box(0.5, 0.72, 0.09, 0x2a2d31, -1.05, 1.02, -0.24, -0.16, 0, 0);
  b.box(0.3, 0.2, 0.07, 0x2a2d31, -1.05, 1.52, -0.19, -0.16, 0, 0);
  b.box(0.06, 0.04, 0.4, 0x1a1b1d, -1.35, 0.9, -0.5); b.box(0.06, 0.04, 0.4, 0x1a1b1d, -0.75, 0.9, -0.5);
  // consoles
  b.box(0.26, 0.52, 0.8, GREY, -1.45, 0.6, -0.56);
  b.box(0.28, 0.03, 0.82, DARKER, -1.45, 0.87, -0.56);
  b.box(0.26, 0.52, 0.8, GREY, -0.65, 0.6, -0.56);
  b.box(0.28, 0.03, 0.82, DARKER, -0.65, 0.87, -0.56);
  // right console switch panel + leds
  b.box(0.2, 0.08, 0.22, 0x1d1f22, -0.65, 0.93, -0.32, 0.35, 0, 0);
  for (let i = 0; i < 4; i++) b.box(0.025, 0.012, 0.025, [0x30d158, 0xff453a, 0xffd60a, 0x30d158][i], -0.71 + i * 0.04, 0.965, -0.31, 0.35, 0, 0, 'emissive');
  // dash pillar cover for monitor
  b.box(0.12, 0.7, 0.12, DARK, x1 - 0.02, 1.15, zf + 0.02);
  // footwell
  b.box(0.55, 0.12, 0.3, 0x15161a, -1.05, 0.42, -1.55, 0.3, 0, 0);
  b.box(1.0, 0.36, 0.05, DARKER, cx, 0.5, zf + 0.12);
  root.add(b.build());
  // switchable work lamps (own materials so they can glow)
  const lampGeo = new THREE.BoxGeometry(0.2, 0.09, 0.09);
  const lamps = [];
  for (const lx of [x0 + 0.2, x1 - 0.2]) {
    const m = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0x555a5e }));
    m.position.set(lx, 2.16, -1.9);
    root.add(m);
    lamps.push(m);
  }

  // glass (single sided; faces outward so it is clear from inside)
  const gb = new Builder();
  const gc = 0x7fb4c9;
  gb.plane(x1 - x0 - 0.06, yt - yb - 0.2, gc, cx, 1.17, zf, 0, Math.PI, 0);           // front, normal -z
  gb.plane(zr - zf - 0.06, 1.22, gc, x0, 1.4, cz, 0, -Math.PI / 2, 0);                  // left, normal -x
  gb.plane(zr - zf - 0.06, 1.22, gc, x1, 1.4, cz, 0, Math.PI / 2, 0);                   // right, normal +x
  gb.plane(x1 - x0 - 0.06, 0.9, gc, cx, 1.5, zr, 0, 0, 0);                              // rear, normal +z
  gb.plane(x1 - x0 - 0.06, 0.86, gc, cx, 2.035, -1.36, Math.PI / 2 + 0.0, 0, 0);       // skylight (normal +y after rot)
  if (!canopy) root.add(gb.build());
  else { const sky = new Builder(); sky.plane(x1 - x0 - 0.06, 0.86, 0xa8c8d8, cx, 2.035, -1.36, Math.PI / 2, 0, 0); root.add(sky.build()); }

  // ---- animated parts
  const parts = { lamps };
  // joysticks
  parts.joyL = joystick(); parts.joyL.position.set(-1.45, 0.885, -0.82);
  parts.joyR = joystick(); parts.joyR.position.set(-0.65, 0.885, -0.82);
  root.add(parts.joyL, parts.joyR);
  // travel levers + pedals
  parts.levL = travelLever(); parts.levL.position.set(-1.25, 0.36, -1.4);
  parts.levR = travelLever(); parts.levR.position.set(-0.85, 0.36, -1.4);
  root.add(parts.levL, parts.levR);
  // pilot lock lever (left console)
  const lk = new THREE.Group();
  const lb = new Builder();
  lb.cyl(0.015, 0.015, 0.34, 0x2d3033, 6, 0, 0.17, 0);
  lb.box(0.04, 0.05, 0.16, 0xd8332c, 0, 0.35, -0.04);
  lk.add(lb.build());
  lk.position.set(-1.6, 0.87, -0.42);
  parts.lock = lk;
  root.add(lk);
  // monitor
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 176;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mon = new THREE.Group();
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.25, 0.04), new THREE.MeshLambertMaterial({ color: 0x0f1012 }));
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.206), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  scr.position.z = 0.022;
  mon.add(bezel, scr);
  mon.position.set(-0.64, 1.28, -1.5);
  mon.rotation.set(0.12, -0.62, 0);
  root.add(mon);
  parts.monitor = { canvas, tex, ctx: canvas.getContext('2d') };
  // wipers (pivot at lower front glass)
  const wiper = new THREE.Group();
  const wb = new Builder();
  wb.box(0.02, 0.02, 0.85, 0x151618, 0, 0, 0, 0, 0, 0);
  wb.box(0.03, 0.012, 0.7, 0x050505, 0, 0.012, 0.0);
  wiper.add(wb.build());
  wiper.position.set(-1.05, 0.46, zf - 0.02);
  wiper.children.forEach((c) => (c.position.z = 0.42));
  parts.wiper = wiper;
  root.add(wiper);
  // dome beacon on cab roof (spins)
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), new THREE.MeshBasicMaterial({ color: 0xff8a1f }));
  beacon.position.set(cx, 2.2, -0.2);
  beacon.visible = false;
  parts.beacon = beacon;
  root.add(beacon);
  root.userData.parts = parts;
  return root;
}

/** Draw the in-cab monitor display. */
export function drawMonitor(parts, s) {
  const { ctx, canvas, tex } = parts.monitor;
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = '#05090d';
  ctx.fillRect(0, 0, W, H);
  // header
  ctx.fillStyle = '#0d2a3a'; ctx.fillRect(0, 0, W, 22);
  ctx.fillStyle = '#7fd4ff'; ctx.font = 'bold 13px sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText(s.name || 'EXCAVATOR', 6, 11);
  ctx.textAlign = 'right'; ctx.fillText(s.clock || '12:00', W - 6, 11); ctx.textAlign = 'left';
  // rpm bar
  const bar = (x, y, w, h, v, col, label, txt) => {
    ctx.fillStyle = '#12202a'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = col; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, v)), h);
    ctx.fillStyle = '#9fb7c4'; ctx.font = '11px sans-serif'; ctx.fillText(label, x, y - 6);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'right'; ctx.fillText(txt, x + w, y - 6); ctx.textAlign = 'left';
  };
  bar(10, 46, 112, 12, s.rpm / 2200, s.rpm > 1900 ? '#ff9f0a' : '#30d158', 'ENGINE', Math.round(s.rpm) + ' rpm');
  bar(134, 46, 112, 12, s.fuel, s.fuel < 0.2 ? '#ff453a' : '#0a84ff', 'FUEL', Math.round(s.fuel * 100) + '%');
  bar(10, 82, 112, 12, s.load, s.load > 0.8 ? '#ff453a' : '#ffd60a', 'HYD LOAD', Math.round(s.load * 100) + '%');
  bar(134, 82, 112, 12, s.bucket, '#bf5af2', 'BUCKET', Math.round(s.bucket * 100) + '%');
  // attachment + mode
  ctx.fillStyle = '#0d2a3a'; ctx.fillRect(8, 108, W - 16, 28);
  ctx.fillStyle = '#ffd60a'; ctx.font = 'bold 14px sans-serif';
  ctx.fillText((s.attachment || '').toUpperCase(), 14, 122);
  // gauges row
  ctx.fillStyle = '#9fb7c4'; ctx.font = '11px sans-serif';
  ctx.fillText('DEPTH', 12, 148); ctx.fillText('TILT', 100, 148); ctx.fillText('SPEED', 176, 148);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 14px sans-serif';
  ctx.fillText((s.depth >= 0 ? '+' : '') + s.depth.toFixed(2) + 'm', 12, 164);
  ctx.fillText(s.tilt.toFixed(0) + '°', 100, 164);
  ctx.fillText(s.speed.toFixed(1) + 'km/h', 176, 164);
  if (s.warn) {
    ctx.fillStyle = '#ff453a'; ctx.fillRect(0, 26, W, 14);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(s.warn, W / 2, 34); ctx.textAlign = 'left';
  }
  tex.needsUpdate = true;
}
