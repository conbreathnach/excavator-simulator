import * as THREE from 'three';
import { World } from '../src/world.js';
import { MAPS } from '../src/maps.js';

const Q = { cells: 512, shadows: 2, terrainShadows: true, triplanar: true, lod0: 75, lod1: 160, viewDist: 520, pebbleRadius: 26, grassRadius: 42, decorDensity: 1, rain: 2600, snow: 2200, dust: 700, debris: 600, trucks: true };
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(960, 540, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 1500);
let world = null;
window.__load = async (id, seed = 12345, opts = {}) => {
  if (world) world.dispose();
  world = new World(scene, renderer, Q);
  const t0 = performance.now();
  await world.build(id, seed, { cls: opts.cls || 'standard', livery: opts.livery || 'yellow' });
  window.__world = world;
  if (opts.time != null) world.sky.setTime(opts.time);
  if (opts.weather) world.sky.setWeather(opts.weather, true);
  return { ms: Math.round(performance.now() - t0), tris: 0 };
};
const ctl0 = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0 };
window.__step = (sec, ctl = {}) => { const n = Math.round(sec * 60); for (let i = 0; i < n; i++) world.update(1 / 60, Object.assign({}, ctl0, ctl), cam.position); return { x: world.machine.s.x, z: world.machine.s.z, load: world.dig.load.total, bodies: world.physics.bodies.length }; };
window.__view = (name, o = {}) => {
  const m = world.machine, e = m.root.position;
  if (name === 'chase') { cam.position.set(e.x + 9, e.y + 5.5, e.z + 11); cam.lookAt(e.x, e.y + 1.8, e.z - 3); }
  else if (name === 'high') { cam.position.set(e.x + 40, e.y + 38, e.z + 50); cam.lookAt(e.x, e.y, e.z - 8); }
  else if (name === 'cab') {
    m.eye.getWorldPosition(cam.position); const q = new THREE.Quaternion(); m.house.getWorldQuaternion(q); cam.quaternion.copy(q); cam.rotateY(-0.12); cam.rotateX(-0.22);
  } else if (name === 'front') { cam.position.set(e.x + 3, e.y + 2.2, e.z - 10); cam.lookAt(e.x, e.y + 1.8, e.z + 4); }
  else if (name === 'free') { cam.position.set(...o.pos); cam.lookAt(...o.look); }
  cam.fov = name === 'cab' ? 78 : 62; cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  world.visuals(1 / 60, cam.position, cam);
  world.visuals(1 / 60, cam.position, cam);
  renderer.render(scene, cam);
  return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
};
document.title = 'ready';
