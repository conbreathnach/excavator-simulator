import * as THREE from 'three';
import { Heightfield, MAT } from '../src/terrain-data.js';
import { TerrainRenderer } from '../src/terrain-render.js';
import { Noise } from '../src/util.js';

const N = 512, SIZE = 256;
const hf = new Heightfield(N, SIZE, 32);
const nz = new Noise(7);
for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
  const x = hf.minX + i * hf.cell, z = hf.minZ + j * hf.cell;
  let hgt = nz.fbm(x * 0.006, z * 0.006, 5) * 14 + nz.fbm(x * 0.03, z * 0.03, 3) * 1.2;
  // flat pad in the middle
  const d = Math.hypot(x, z); const pad = 1 - Math.min(1, Math.max(0, (d - 30) / 30));
  hgt = hgt * (1 - pad) + 0.0 * pad;
  hf.h[j * hf.W + i] = hgt;
}
hf.rk.fill(-6); hf.waterLevel = -3.5;
hf.surf.fill(MAT.GRASS); hf.skin.fill(3); hf.top.fill(22); hf.sub.fill(MAT.CLAY);
hf.finalize();
window.__hf = hf;

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(960, 540, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9dc4e8);
scene.fog = new THREE.Fog(0xb9d3e6, 80, 420);
const sun = new THREE.DirectionalLight(0xfff2dd, 3.0);
sun.position.set(60, 90, 40); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera; sc.left = -50; sc.right = 50; sc.top = 50; sc.bottom = -50; sc.near = 1; sc.far = 300;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x6b5a3a, 1.1));
const tr = new TerrainRenderer(hf, scene);
const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 900);
const scenarios = {
  a: () => { cam.position.set(-20, hf.heightAt(-20, 30) + 6, 30); cam.lookAt(10, hf.heightAt(10, -5) + 1, -5); },
  b: () => { cam.position.set(60, hf.heightAt(60, 20) + 40, 90); cam.lookAt(-10, 0, -20); },
  c: () => { cam.position.set(2, hf.heightAt(2, 2) + 1.6, 4); cam.lookAt(0, hf.heightAt(0, -3), -3); },
};
window.__render = (sc) => {
  scenarios[sc || 'a']();
  sun.target.position.set(cam.position.x, 0, cam.position.z);
  sun.position.set(cam.position.x + 60, 90, cam.position.z + 40);
  const t0 = performance.now();
  tr.buildAll(cam.position);
  tr.update(cam.position, 1e9);
  tr.update(cam.position, 1e9);
  renderer.render(scene, cam);
  return { ms: performance.now() - t0, stats: tr.stats, info: renderer.info.render };
};
document.title = 'ready';
