import { Heightfield, MAT } from '../src/terrain-data.js';
import { Physics, Body, Shapes } from '../src/physics.js';

const hf = new Heightfield(128, 64, 32);
for (let j = 0; j <= hf.N; j++) for (let i = 0; i <= hf.N; i++) {
  const x = hf.minX + i * hf.cell, z = hf.minZ + j * hf.cell;
  hf.h[j * hf.W + i] = 0.12 * x + (x > 8 ? -(x - 8) * 0.12 : 0) ;  // gentle slope then flat
}
hf.rk.fill(-50); hf.finalize();
const ph = new Physics(hf);
const mk = (shape, mass, opts) => new Body(shape, mass, opts);
const rock = ph.addBody(mk(Shapes.sphere(0.5), 1500, { restitution: 0.2, rollK: 0.3 }), 0, 4, 0);
const crate = ph.addBody(mk(Shapes.box(0.4, 0.4, 0.4), 120), 3, 3, 2);
const barrel = ph.addBody(mk(Shapes.cylY(0.29, 0.45), 60, { restitution: 0.3, rollK: 0.03 }), -3, 3, -2);
const log = ph.addBody(mk(Shapes.cylAxis(0.25, 1.5, 'x'), 300, { rollK: 0.03 }), 5, 3, -4);
const flatRock = ph.addBody(mk(Shapes.sphere(0.4), 800, { rollK: 0.3 }), 20, 3, 0);
const dt = 1 / 60;
let t0 = Date.now();
for (let s = 0; s < 60 * 8; s++) ph.step(dt);
console.log('sim ms', Date.now() - t0, 'awake', ph.stats.awake);
const rep = (n, b, r) => {
  const g = hf.heightAt(b.p[0], b.p[2]);
  console.log(n.padEnd(8), 'pos', b.p.map((v) => v.toFixed(2)).join(','), 'ground', g.toFixed(2), 'h-above', (b.p[1] - g).toFixed(2), 'expected~', r, 'asleep', b.asleep, 'speed', Math.hypot(...b.v).toFixed(3));
};
rep('rock', rock, '0.5/cos');
rep('crate', crate, '0.4+');
rep('barrel', barrel, '0.45+');
rep('log', log, '0.25+');
rep('flat', flatRock, '0.4');

// kinematic push test: a box moving +x at 1.5 m/s pushing a resting rock on flat ground
const hf2 = new Heightfield(128, 64, 32); hf2.h.fill(0); hf2.rk.fill(-50); hf2.finalize();
const ph2 = new Physics(hf2);
const r2 = ph2.addBody(mk(Shapes.sphere(0.3), 500, { rollK: 0.3 }), 2, 0.3, 0);
for (let s = 0; s < 120; s++) ph2.step(dt);
console.log('rock rest asleep', r2.asleep, 'y', r2.p[1].toFixed(3));
let bx = -1;
for (let s = 0; s < 240; s++) {
  bx += 1.5 * dt;
  ph2.setKinematic(0, bx, 0.6, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0.3, 0.6, 1.0);
  ph2.step(dt);
}
console.log('after push: rock x', r2.p[0].toFixed(2), 'box front x', (bx + 0.3).toFixed(2), 'rock vx', r2.v[0].toFixed(2), 'asleep', r2.asleep);
// static wall: rock thrown at it
const hf3 = new Heightfield(128, 64, 32); hf3.h.fill(0); hf3.rk.fill(-50); hf3.finalize();
const ph3 = new Physics(hf3);
ph3.addStaticBox(5, 1, 0, 0.3, 1, 3, 0);
const r3 = ph3.addBody(mk(Shapes.sphere(0.3), 300), 0, 0.3, 0);
r3.v[0] = 12;
for (let s = 0; s < 180; s++) ph3.step(dt);
console.log('wall test: rock x', r3.p[0].toFixed(2), '(wall face at 4.7)', 'vx', r3.v[0].toFixed(2));
