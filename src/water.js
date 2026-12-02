// Water: one big shader quad at the water level. Depth comes from a packed copy of the terrain heights,
// so lakes, the sea and pits dug below the water table all fill with soft shorelines and foam.
import * as THREE from 'three';

const HMIN = -120, HRANGE = 240;

const VS = `
#include <fog_pars_vertex>
varying vec3 vWorld;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FS = `
#include <common>
#include <fog_pars_fragment>
varying vec3 vWorld;
uniform sampler2D uHeight;
uniform float uSize, uN, uLevel, uTime, uHasMap, uOutside;
uniform vec3 uShallow, uDeep, uSky, uSunDir, uSunColor;
uniform float uWaveAmp;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float terrainH(ivec2 c){
  c = clamp(c, ivec2(0), ivec2(int(uN)));
  vec4 t = texelFetch(uHeight, c, 0) * 255.0;
  return (t.r * 256.0 + t.g) / 65535.0 * ${HRANGE.toFixed(1)} + (${HMIN.toFixed(1)});
}
float depthAt(vec2 xz){
  vec2 uv = (xz + uSize * 0.5) / uSize * uN;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > uN || uv.y > uN) return uOutside > 0.5 ? 40.0 : -1.0;
  ivec2 i = ivec2(floor(uv)); vec2 f = fract(uv);
  float h = mix(mix(terrainH(i), terrainH(i + ivec2(1,0)), f.x), mix(terrainH(i + ivec2(0,1)), terrainH(i + ivec2(1,1)), f.x), f.y);
  return uLevel - h;
}
void main(){
  float depth = depthAt(vWorld.xz);
  if (depth <= 0.0) discard;
  vec2 p = vWorld.xz;
  // ripples
  float t = uTime;
  float n1 = noise(p * 0.9 + vec2(t * 0.35, t * 0.2));
  float n2 = noise(p * 2.3 - vec2(t * 0.5, -t * 0.3));
  float n3 = noise(p * 0.18 + vec2(-t * 0.08, t * 0.05));
  vec2 g = vec2(n1 - 0.5 + (n2 - 0.5) * 0.5, noise(p * 0.9 + vec2(t * 0.35, t * 0.2) + 7.3) - 0.5 + (noise(p * 2.3 + 9.1 - vec2(t * 0.5, -t * 0.3)) - 0.5) * 0.5) * (0.35 + uWaveAmp);
  vec3 nrm = normalize(vec3(g.x, 1.0, g.y));
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - clamp(dot(V, nrm), 0.0, 1.0), 3.0);
  vec3 base = mix(uShallow, uDeep, smoothstep(0.0, 3.5, depth));
  vec3 col = mix(base, uSky, clamp(fres * 0.85 + 0.12, 0.0, 1.0));
  // sun glint
  vec3 H = normalize(V + uSunDir);
  float spec = pow(max(dot(nrm, H), 0.0), 120.0) * step(0.0, uSunDir.y);
  col += uSunColor * spec * 1.4;
  // shoreline foam
  float foamW = 1.0 - smoothstep(0.0, 0.32 + 0.12 * n3, depth);
  float foam = foamW * (0.55 + 0.45 * noise(p * 3.0 + t * 0.6));
  col = mix(col, vec3(0.95, 0.98, 1.0), clamp(foam, 0.0, 1.0) * 0.9);
  float alpha = mix(0.35, 0.9, smoothstep(0.0, 1.4, depth));
  alpha = max(alpha, foam * 0.9);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class Water {
  constructor(hf, scene) {
    this.hf = hf;
    this.scene = scene;
    this.level = hf.waterLevel;
    const n = hf.W;
    this.data = new Uint8Array(n * n * 4);
    this.tex = new THREE.DataTexture(this.data, n, n, THREE.RGBAFormat);
    this.tex.magFilter = THREE.NearestFilter; this.tex.minFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    this.tex.flipY = false;
    this._packAll();
    this.tex.needsUpdate = true;
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uHeight: { value: this.tex }, uSize: { value: hf.size }, uN: { value: hf.N }, uLevel: { value: this.level }, uTime: { value: 0 }, uHasMap: { value: 1 }, uOutside: { value: 0 },
      uShallow: { value: new THREE.Color(0x4f9a9e) }, uDeep: { value: new THREE.Color(0x0e3d5c) }, uSky: { value: new THREE.Color(0x9ec4e0) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color(1, 0.95, 0.85) }, uWaveAmp: { value: 0.1 },
    }]);
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, fog: true })
    );
    this.mesh.position.y = this.level;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    this.lastVersion = hf.version;
    this.accum = 0;
    this.enabled = this.level > -1000;
    this.mesh.visible = this.enabled;
  }
  _pack(idx) {
    const v = Math.min(1, Math.max(0, (this.hf.h[idx] - (-120)) / HRANGE));
    const q = Math.round(v * 65535);
    const o = idx * 4;
    this.data[o] = q >> 8; this.data[o + 1] = q & 255; this.data[o + 2] = 0; this.data[o + 3] = 255;
  }
  _packAll() { for (let i = 0; i < this.hf.h.length; i++) this._pack(i); }
  setOutside(v) { this.uniforms.uOutside.value = v ? 1 : 0; }
  setLevel(l) { this.level = l; this.mesh.position.y = l; this.uniforms.uLevel.value = l; this.enabled = l > -1000; this.mesh.visible = this.enabled; }
  update(dt, t, sky) {
    if (!this.enabled) return;
    this.uniforms.uTime.value = t;
    this.accum += dt;
    if (this.hf.version !== this.lastVersion && this.accum > 0.35) {
      this.accum = 0;
      this.lastVersion = this.hf.version;
      this._packAll();
      this.tex.needsUpdate = true;
    }
    if (sky) {
      this.uniforms.uSky.value.copy(sky.fog.color).lerp(this.uniforms.uSky.value.set(0x9ec4e0), 0.0);
      this.uniforms.uSunDir.value.copy(sky.dir);
      this.uniforms.uSunColor.value.copy(sky.sun.color).multiplyScalar(Math.max(0, sky.dir.y > 0 ? 1 : 0.1));
      const night = sky.getDarkness();
      this.uniforms.uShallow.value.set(0x4f9a9e).multiplyScalar(1 - night * 0.8);
      this.uniforms.uDeep.value.set(0x0e3d5c).multiplyScalar(1 - night * 0.8);
      this.uniforms.uWaveAmp.value = 0.1 + sky.wx.wind * 0.35;
    }
  }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.tex.dispose(); }
}
