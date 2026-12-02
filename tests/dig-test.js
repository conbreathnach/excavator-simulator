import * as THREE from 'three';
import { Heightfield, MAT, MATS } from '../src/terrain-data.js';
import { TerrainRenderer } from '../src/terrain-render.js';
import { Excavator } from '../src/excavator.js';
import { makeAttachment } from '../src/attachments.js';
import { DigSystem } from '../src/dig.js';
import { PointSystem, DebrisSystem } from '../src/particles.js';

const N = 256, SIZE = 128;
const hf = new Heightfield(N, SIZE, 32);
for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) hf.h[j * hf.W + i] = 0;
hf.rk.fill(-12); hf.surf.fill(MAT.GRASS); hf.skin.fill(3); hf.top.fill(20); hf.sub.fill(MAT.CLAY);
hf.finalize();
window.__hf = hf;
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(960, 540, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9dc4e8); scene.fog = new THREE.Fog(0xb9d3e6, 60, 300);
const sun = new THREE.DirectionalLight(0xfff2dd, 3.0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera; sc.left = -20; sc.right = 20; sc.top = 20; sc.bottom = -20; sc.near = 1; sc.far = 200;
scene.add(sun, sun.target, new THREE.HemisphereLight(0xcfe6ff, 0x6b5a3a, 1.2));
const tr = new TerrainRenderer(hf, scene, { lod0: 50, lod1: 100 });
const pal = tr.pal;
const dust = new PointSystem(600); const sparks = new PointSystem(200, { additive: true, soft: 1 });
const debris = new DebrisSystem(500); debris.setPalette(pal);
scene.add(dust.points, sparks.points, debris.mesh);
debris.hooks.heightAt = (x, z) => hf.heightAt(x, z);
debris.hooks.onLand = (x, z, vol, mat) => hf.deposit(x, z, vol, mat);
const dig = new DigSystem(hf, { dust, sparks, debris }, pal);
const ex = new Excavator({ cls: 'standard' });
scene.add(ex.root);
ex.setAttachment(makeAttachment('gp'));
ex.placeAt(0, 0, 0, hf);
const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 600);
dust.setScale(540, 60);
window.__ex = ex; window.__dig = dig;
const ctlBase = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0 };
const step = (dt, ctl) => {
  ex.update(dt, Object.assign({}, ctlBase, ctl), { terrain: hf });
  dig.update(dt, ex, ctl);
  hf.relax(3000);
  debris.update(dt); dust.update(dt, (x, z) => hf.heightAt(x, z)); sparks.update(dt, (x, z) => hf.heightAt(x, z));
};
window.__run = (seconds, ctl, dt = 1 / 60) => { const n = Math.round(seconds / dt); for (let i = 0; i < n; i++) step(dt, ctl); return { load: +dig.load.total.toFixed(3), net: +hf.netVolume().toFixed(2), boom: +ex.s.boom.toFixed(2), arm: +ex.s.arm.toFixed(2), bucket: +ex.s.bucket.toFixed(2), resist: +ex.s.resist.toFixed(2), clods: debris.n }; };
window.__tip = () => { const v = new THREE.Vector3(); const att = ex.attachment; att.group.updateWorldMatrix(true, false); v.set(0, -1.25, 0).applyMatrix4(att.group.matrixWorld); return [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)]; };
window.__shot = (name) => {
  const e = ex.root.position;
  if (name === 'side') { cam.position.set(e.x + 11, e.y + 3.5, e.z - 3); cam.lookAt(e.x, e.y + 1.0, e.z - 4.5); }
  if (name === 'close') { cam.position.set(e.x + 6.5, e.y + 2.2, e.z - 5.5); cam.lookAt(e.x, e.y + 0.2, e.z - 5.8); }
  sun.position.set(e.x + 30, 50, e.z + 20); sun.target.position.copy(e);
  tr.update(cam.position, 1e9);
  renderer.render(scene, cam);
  return { calls: renderer.info.render.calls };
};
tr.buildAll(cam.position);
document.title = 'ready';
