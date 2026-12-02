import * as THREE from 'three';
import { Heightfield, MAT } from '../src/terrain-data.js';
import { TerrainRenderer } from '../src/terrain-render.js';
import { Excavator } from '../src/excavator.js';
import { makeAttachment } from '../src/attachments.js';

const N = 256, SIZE = 128;
const hf = new Heightfield(N, SIZE, 32);
for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
  const x = hf.minX + i * hf.cell, z = hf.minZ + j * hf.cell;
  hf.h[j * hf.W + i] = Math.sin(x * 0.07) * 0.5 + Math.cos(z * 0.05) * 0.4;
}
hf.rk.fill(-6); hf.surf.fill(MAT.GRASS); hf.skin.fill(3); hf.top.fill(22); hf.sub.fill(MAT.CLAY);
hf.finalize();

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(960, 540, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9dc4e8);
scene.fog = new THREE.Fog(0xb9d3e6, 60, 300);
const sun = new THREE.DirectionalLight(0xfff2dd, 3.0);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera; sc.left = -20; sc.right = 20; sc.top = 20; sc.bottom = -20; sc.near = 1; sc.far = 200;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x6b5a3a, 1.2));
const tr = new TerrainRenderer(hf, scene, { lod0: 50, lod1: 100 });
const ex = new Excavator({ cls: window.location.hash.slice(1) || 'standard', livery: 'yellow' });
scene.add(ex.root);
ex.setAttachment(makeAttachment('gp'));
ex.placeAt(0, 0, 0, hf);
window.__ex = ex;
window.__setAtt = (id) => { ex.setAttachment(makeAttachment(id)); ex.updateKinematics(); ex.syncRoot(); return ex.attachment.name; };
const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 600);
const pose = (o) => { Object.assign(ex.s, o); ex.updateKinematics(); ex.syncRoot(); };
window.__shot = (name, p) => {
  if (p) pose(p);
  const e = ex.root.position;
  if (name === 'side') { cam.position.set(e.x + 14, e.y + 3.5, e.z - 1); cam.lookAt(e.x, e.y + 2.5, e.z - 2); }
  else if (name === 'front') { cam.position.set(e.x + 6, e.y + 3.2, e.z - 11); cam.lookAt(e.x, e.y + 2.0, e.z); }
  else if (name === 'rear') { cam.position.set(e.x - 6, e.y + 3.5, e.z + 9); cam.lookAt(e.x, e.y + 1.8, e.z); }
  else if (name === 'cab') {
    ex.eye.getWorldPosition(cam.position);
    const q = new THREE.Quaternion(); ex.house.getWorldQuaternion(q); cam.quaternion.copy(q);
    cam.rotateX(-0.25);
    cam.fov = 78; cam.updateProjectionMatrix();
  }
  else if (name === 'bucket') {
    const bp = new THREE.Vector3(); ex.bucketFrame.getWorldPosition(bp);
    cam.position.set(bp.x + 4.2, bp.y + 0.2, bp.z - 0.3); cam.lookAt(bp.x, bp.y - 0.4 + (p && p.ly || 0), bp.z);
  }
  else if (name === 'top') { cam.position.set(e.x, e.y + 16, e.z + 0.1); cam.lookAt(e.x, e.y, e.z - 1); }
  sun.position.set(e.x + 30, 50, e.z + 20); sun.target.position.copy(e.clone());
  tr.buildAll(cam.position); tr.update(cam.position, 1e9);
  renderer.render(scene, cam);
  return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
};
document.title = 'ready';
