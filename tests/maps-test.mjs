import * as THREE from 'three';
import { Heightfield } from '../src/terrain-data.js';
import { Physics } from '../src/physics.js';
import { Scenery } from '../src/scenery.js';
import { Props } from '../src/props.js';
import { MapCtx } from '../src/mapgen.js';
import { MAPS } from '../src/maps.js';
import { Rand } from '../src/util.js';

const only = process.argv[2];
for (const def of MAPS) {
  if (only && def.id !== only) continue;
  const t0 = Date.now();
  const scene = new THREE.Scene();
  const hf = new Heightfield(512, 256, 32);
  hf.palette = def.palette.slice();
  const physics = new Physics(hf);
  const rng = new Rand(42);
  const world = { hf, physics, group: new THREE.Group(), scene, q: { sceneryDensity: Number(process.env.DENS || 1) } };
  world.scenery = new Scenery(scene, physics, hf, rng.fork(9));
  world.props = new Props(scene, physics, hf, { rocks: def.rocks }, rng.fork(3));
  const ctx = new MapCtx(world, 12345);
  try {
    def.gen(ctx);
    world.scenery.finalize(def.treeTint);
  } catch (e) { console.log('FAIL', def.id, e.stack.split('\n').slice(0, 4).join('\n')); continue; }
  let mn = 1e9, mx = -1e9, nan = 0, wet = 0;
  for (let i = 0; i < hf.h.length; i++) { const v = hf.h[i]; if (!isFinite(v)) nan++; if (v < mn) mn = v; if (v > mx) mx = v; if (hf.waterLevel > -1000 && v < hf.waterLevel) wet++; }
  // settle bodies a little
  for (let i = 0; i < 60; i++) physics.step(1 / 60);
  const sp = ctx.spawn;
  console.log(def.id.padEnd(12), 'gen', (Date.now() - t0) + 'ms', 'h', mn.toFixed(1), '..', mx.toFixed(1), 'nan', nan, 'water%', (100 * wet / hf.h.length).toFixed(1),
    'trees', world.scenery.treeCount, 'bodies', physics.bodies.length, 'statics', physics.sObb.length + '/' + physics.sCap.length + '/' + physics.sSph.length,
    'spawnH', hf.heightAt(sp.x, sp.z).toFixed(2), 'truck', ctx.truck.in.length + ctx.truck.out.length);
}
