// Sky dome, day/night cycle, lighting, fog and weather (rain / snow / fog / storm).
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './util.js';

const C = (h) => new THREE.Color(h);

// colour keyframes indexed by sun elevation
const KEYS = [
  { e: -0.25, zenith: 0x050a1c, horizon: 0x16213f, sun: 0xa8bcff, sunI: 1.0, hemiSky: 0x3d5394, hemiGnd: 0x1e2234, hemiI: 1.25, fog: 0x101a33, exp: 1.5 },
  { e: -0.06, zenith: 0x1c2b5c, horizon: 0x7a5c86, sun: 0xff9a66, sunI: 0.8, hemiSky: 0x7584b4, hemiGnd: 0x38323c, hemiI: 1.1, fog: 0x6a5a80, exp: 1.3 },
  { e: 0.06, zenith: 0x3a5ea8, horizon: 0xf3a56d, sun: 0xffb066, sunI: 2.6, hemiSky: 0xb4c0dc, hemiGnd: 0x58463a, hemiI: 1.15, fog: 0xe3a37a, exp: 1.12 },
  { e: 0.3, zenith: 0x3d86d8, horizon: 0xcfdfee, sun: 0xffe9c8, sunI: 3.0, hemiSky: 0xc4dcff, hemiGnd: 0x65553a, hemiI: 1.12, fog: 0xc6d9ea, exp: 1.0 },
  { e: 0.7, zenith: 0x2f7fe0, horizon: 0xbad8f4, sun: 0xfff4e0, sunI: 3.3, hemiSky: 0xcfe6ff, hemiGnd: 0x6d5c3c, hemiI: 1.2, fog: 0xc2daf0, exp: 1.0 },
];
const _a = new THREE.Color(), _b = new THREE.Color();

function sampleKeys(e) {
  let i = 0;
  while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
  const k0 = KEYS[i], k1 = KEYS[i + 1];
  const t = clamp((e - k0.e) / (k1.e - k0.e), 0, 1);
  const out = {};
  for (const key of ['zenith', 'horizon', 'sun', 'hemiSky', 'hemiGnd', 'fog']) out[key] = C(k0[key]).lerp(C(k1[key]), t);
  for (const key of ['sunI', 'hemiI', 'exp']) out[key] = lerp(k0[key], k1[key], t);
  return out;
}

const WEATHER = {
  clear: { cover: 0.34, light: 1.0, grey: 0.0, fogNear: 140, fogFar: 720, precip: 0, wind: 0.2 },
  cloudy: { cover: 0.7, light: 0.72, grey: 0.35, fogNear: 100, fogFar: 600, precip: 0, wind: 0.5 },
  rain: { cover: 0.92, light: 0.45, grey: 0.7, fogNear: 30, fogFar: 300, precip: 1, wind: 0.7 },
  storm: { cover: 1.0, light: 0.3, grey: 0.85, fogNear: 20, fogFar: 220, precip: 1.6, wind: 1.0 },
  fog: { cover: 0.5, light: 0.6, grey: 0.5, fogNear: 4, fogFar: 95, precip: 0, wind: 0.1 },
  snow: { cover: 0.85, light: 0.65, grey: 0.5, fogNear: 16, fogFar: 280, precip: -1, wind: 0.3 },
};
export const WEATHER_LIST = Object.keys(WEATHER);

const SKY_VS = `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w * 0.99999;
}`;
const SKY_FS = `
varying vec3 vDir;
uniform vec3 uZenith, uHorizon, uSunColor, uSunDir, uMoonDir, uCloudLit, uCloudDark;
uniform float uCover, uTime, uNight, uSunVis, uGrey;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return v; }
void main(){
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.5));
  // haze band near the horizon
  col = mix(col, uHorizon, exp(-h * 9.0) * 0.45);
  float sd = max(dot(d, uSunDir), 0.0);
  float vis = (1.0 - uCover * 0.8) * uSunVis;
  col += uSunColor * (pow(sd, 900.0) * 3.0 + pow(sd, 18.0) * 0.28 + pow(sd, 4.0) * 0.06) * vis;
  // stars + moon
  if (uNight > 0.01 && d.y > 0.0) {
    vec2 uv = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * vec2(70.0, 70.0);
    vec2 c = floor(uv); vec2 f = fract(uv) - 0.5;
    float r = hash(c);
    vec2 off = (vec2(hash(c + 3.1), hash(c + 7.7)) - 0.5) * 0.7;
    float st = step(0.985, r) * smoothstep(0.16, 0.0, length(f - off)) * (0.5 + 0.5 * hash(c + 1.3));
    col += vec3(0.9, 0.95, 1.0) * st * uNight * (1.0 - uCover) * smoothstep(0.0, 0.25, d.y);
    float md = dot(d, uMoonDir);
    col += vec3(0.85, 0.9, 1.0) * smoothstep(0.9993, 0.9996, md) * uNight * (1.0 - uCover * 0.8);
    col += vec3(0.2, 0.26, 0.4) * pow(max(md, 0.0), 60.0) * uNight * 0.25;
  }
  // clouds on a projected plane
  if (d.y > 0.01) {
    vec2 p = d.xz / (d.y + 0.18) * 1.3 + vec2(uTime * 0.012, uTime * 0.004);
    float n = fbm(p) * 0.75 + fbm(p * 2.7 + 4.0) * 0.25;
    float th = 1.0 - uCover;
    float cl = smoothstep(th, th + 0.28, n) * smoothstep(0.0, 0.22, d.y);
    float lit = clamp(dot(vec3(0.0, 1.0, 0.0), uSunDir) * 0.6 + 0.5, 0.0, 1.0);
    vec3 cc = mix(uCloudDark, uCloudLit, clamp(0.35 + (1.0 - n) * 0.6 + lit * 0.2, 0.0, 1.0));
    cc = mix(cc, uHorizon * 0.9, uGrey * 0.4);
    col = mix(col, cc, cl * (0.55 + 0.4 * uCover));
  }
  // below the horizon blend into haze
  float below = smoothstep(0.0, -0.12, d.y);
  col = mix(col, uHorizon * 0.8, below);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const PRECIP_VS = `
attribute vec3 aSeed; attribute float aEnd;
uniform vec3 uCam; uniform vec3 uBox; uniform float uTime, uSpeed, uWind, uLen, uSize;
varying float vA;
void main(){
  vec3 rel = aSeed * uBox;
  rel.y -= uTime * uSpeed;
  rel.x += uTime * uWind + sin(uTime * 0.7 + aSeed.z * 20.0) * (uSize > 0.0 ? 0.6 : 0.0);
  vec3 q = uBox * (fract((rel - uCam) / uBox) - 0.5);
  vec3 wp = uCam + q;
  wp += aEnd * vec3(uWind, uSpeed, 0.0) * -uLen * 0.0 + aEnd * vec3(-uWind, uSpeed, 0.0) * uLen;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * 520.0 / max(0.3, -mv.z);
  float fade = 1.0 - smoothstep(0.35, 0.5, length(q.xz / uBox.xz));
  vA = fade * (1.0 - aEnd * 0.8);
}`;
const PRECIP_FS = `
varying float vA; uniform vec3 uColor; uniform float uOpacity; uniform float uPoint;
void main(){
  float a = vA * uOpacity;
  if (uPoint > 0.5) { vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard; a *= 1.0 - r; }
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

class Precip {
  constructor(count, line) {
    this.line = line;
    const n = line ? count * 2 : count;
    const seed = new Float32Array(n * 3), end = new Float32Array(n);
    for (let i = 0; i < count; i++) {
      const a = Math.random(), b = Math.random(), c = Math.random();
      if (line) {
        seed.set([a, b, c], i * 6); seed.set([a, b, c], i * 6 + 3);
        end[i * 2] = 0; end[i * 2 + 1] = 1;
      } else seed.set([a, b, c], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.uniforms = {
      uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(34, 22, 34) },
      uTime: { value: 0 }, uSpeed: { value: line ? 22 : 1.6 }, uWind: { value: 3 }, uLen: { value: line ? 0.045 : 0 },
      uSize: { value: line ? 0 : 0.06 }, uColor: { value: new THREE.Color(line ? 0xb8c4d6 : 0xffffff) }, uOpacity: { value: line ? 0.38 : 0.85 }, uPoint: { value: line ? 0 : 1 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: PRECIP_VS, fragmentShader: PRECIP_FS, transparent: true, depthWrite: false });
    this.obj = line ? new THREE.LineSegments(g, mat) : new THREE.Points(g, mat);
    this.obj.frustumCulled = false;
    this.obj.visible = false;
    this.obj.renderOrder = 12;
  }
}

export class Sky {
  constructor(scene, renderer, opts = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.time = opts.time ?? 10;       // hours
    this.timeScale = opts.timeScale ?? 0; // game hours per real second
    this.weatherName = 'clear';
    this.wx = { ...WEATHER.clear };
    this.wxTarget = { ...WEATHER.clear };
    this.lat = opts.tilt ?? -0.35;
    this.style = opts.style || null; // {zenithMul, tint...}
    this.baseExposure = 1.0;
    // dome
    const geo = new THREE.SphereGeometry(900, 32, 16);
    this.uniforms = {
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunColor: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uCloudLit: { value: new THREE.Color(1, 1, 1) }, uCloudDark: { value: new THREE.Color(0.5, 0.55, 0.62) },
      uCover: { value: 0.3 }, uTime: { value: 0 }, uNight: { value: 0 }, uSunVis: { value: 1 }, uGrey: { value: 0 },
    };
    this.dome = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false }));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);
    // lights
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.sun, this.sun.target, this.hemi);
    scene.fog = new THREE.Fog(0xc6d9ea, 140, 720);
    this.fog = scene.fog;
    this.scene.background = null;
    // precipitation
    this.rain = new Precip(opts.rainCount ?? 2600, true);
    this.snow = new Precip(opts.snowCount ?? 2200, false);
    scene.add(this.rain.obj, this.snow.obj);
    this.shadowSize = 48;
    this.shadowRes = 2048;
    this.lightning = 0;
    this.lightningT = 6;
    this.darkness = 0;
    this.sunElev = 0.5;
    this.skyColor = new THREE.Color();
    this.dir = new THREE.Vector3();
    this.thunder = null;   // callback when lightning strikes
    this.followSnap = new THREE.Vector3();
    this.mood = null;
    this.setQuality(opts.shadows ?? 2);
  }

  setQuality(level) {
    // 0 none, 1 low, 2 high
    this.sun.castShadow = level > 0;
    const res = level >= 2 ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== res) {
      this.sun.shadow.mapSize.set(res, res);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    this.shadowSize = level >= 2 ? 48 : 34;
    const s = this.sun.shadow.camera;
    s.left = -this.shadowSize; s.right = this.shadowSize; s.top = this.shadowSize; s.bottom = -this.shadowSize; s.near = 1; s.far = 320;
    s.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04;
  }

  setWeather(name, instant = false) {
    if (!WEATHER[name]) name = 'clear';
    this.weatherName = name;
    this.wxTarget = { ...WEATHER[name] };
    if (instant) this.wx = { ...this.wxTarget };
  }
  setTime(h) { this.time = ((h % 24) + 24) % 24; }
  get clockString() {
    const h = Math.floor(this.time), m = Math.floor((this.time - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  update(dt, camPos, followPos, wallTime) {
    this.time = (this.time + this.timeScale * dt) % 24;
    const wx = this.wx, wt = this.wxTarget;
    const k = 1 - Math.exp(-0.6 * dt);
    for (const key of Object.keys(wt)) wx[key] += (wt[key] - wx[key]) * k;
    // sun position
    const ang = ((this.time - 6) / 12) * Math.PI;
    const sx = Math.cos(ang) * 0.92, sy = Math.sin(ang), sz = this.lat;
    this.dir.set(sx, sy, sz).normalize();
    const e = this.dir.y;
    this.sunElev = e;
    const P = sampleKeys(e);
    const m = this.style;
    // weather desaturation / dimming
    const grey = wx.grey;
    const lum = (c) => c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
    const desat = (c, g, dim = 1) => { const l = lum(c); c.r = (c.r + (l - c.r) * g) * dim; c.g = (c.g + (l - c.g) * g) * dim; c.b = (c.b + (l - c.b) * g) * dim; return c; };
    desat(P.zenith, grey, 1 - grey * 0.25); desat(P.horizon, grey, 1 - grey * 0.12); desat(P.fog, grey, 1 - grey * 0.15);
    desat(P.hemiSky, grey * 0.8, 1); desat(P.sun, grey * 0.6, 1);
    if (m) {
      if (m.zenith) P.zenith.lerp(C(m.zenith), m.mix ?? 0.75);
      if (m.horizon) P.horizon.lerp(C(m.horizon), m.mix ?? 0.75);
      if (m.fog) P.fog.lerp(C(m.fog), m.mix ?? 0.75);
      if (m.hemiGnd) P.hemiGnd.lerp(C(m.hemiGnd), 0.5);
    }
    const night = smoothstep(0.02, -0.18, e);
    this.darkness = clamp(night + (1 - wx.light) * 0.25, 0, 1);
    // lights: sun when up, moon when down
    const moonUp = smoothstep(-0.03, -0.12, e);
    const sunUp = smoothstep(-0.05, 0.03, e);
    const li = wx.light;
    this.sun.color.copy(P.sun);
    const sunLight = P.sunI * li * sunUp + 0.8 * li * moonUp * (1 - sunUp);
    this.sun.intensity = Math.max(0.05, sunLight);
    const useDir = e > -0.04 ? this.dir : this._moon(this.dir);
    // shadow follows the player and snaps to texels to avoid shimmer
    const fp = followPos || camPos;
    const texel = (this.shadowSize * 2) / this.sun.shadow.mapSize.x;
    const sxn = Math.round(fp.x / texel) * texel, szn = Math.round(fp.z / texel) * texel;
    this.sun.target.position.set(sxn, fp.y, szn);
    this.sun.position.set(sxn + useDir.x * 150, fp.y + useDir.y * 150, szn + useDir.z * 150);
    this.sun.target.updateMatrixWorld();
    this.hemi.color.copy(P.hemiSky); this.hemi.groundColor.copy(P.hemiGnd);
    this.hemi.intensity = P.hemiI * (0.55 + 0.45 * li) + this.lightning * 2.5;
    // fog + sky uniforms
    this.fog.color.copy(P.fog);
    this.fog.near = wx.fogNear; this.fog.far = wx.fogFar;
    const u = this.uniforms;
    u.uZenith.value.copy(P.zenith); u.uHorizon.value.copy(P.fog.clone().lerp(P.horizon, 0.5));
    u.uSunColor.value.copy(P.sun);
    u.uSunDir.value.copy(this.dir);
    u.uMoonDir.value.copy(this._moon(this.dir, true));
    u.uCover.value = clamp(wx.cover, 0, 1);
    u.uTime.value = (wallTime ?? performance.now() / 1000) * (0.6 + wx.wind);
    u.uNight.value = night;
    u.uSunVis.value = smoothstep(-0.12, 0.0, e);
    u.uGrey.value = grey;
    const lit = lum(P.sun);
    u.uCloudLit.value.setRGB(0.9 + lit * 0.1, 0.9 + lit * 0.1, 0.92).multiplyScalar(0.25 + 0.75 * clamp(e * 3 + 0.5, 0.05, 1) * li + 0.12);
    u.uCloudDark.value.copy(u.uCloudLit.value).multiplyScalar(0.55);
    this.dome.position.copy(camPos);
    this.skyColor.copy(P.fog);
    this.renderer.toneMappingExposure = P.exp * this.baseExposure;
    // precipitation
    this._precip(dt, camPos, wallTime ?? performance.now() / 1000);
    // lightning
    if (this.weatherName === 'storm') {
      this.lightningT -= dt;
      if (this.lightningT <= 0) { this.lightning = 1; this.lightningT = 4 + Math.random() * 12; if (this.thunder) setTimeout(() => this.thunder(), 300 + Math.random() * 1800); }
    }
    this.lightning = Math.max(0, this.lightning - dt * 3.5);
    if (this.lightning > 0.4) this.lightning *= 0.9 + Math.random() * 0.2;
    if (this.lightning > 0) { this.uniforms.uHorizon.value.multiplyScalar(1 + this.lightning * 2); this.uniforms.uZenith.value.multiplyScalar(1 + this.lightning); }
  }
  _moon(d, copy) {
    const m = this._m || (this._m = new THREE.Vector3());
    m.set(-d.x * 0.8, -d.y, -d.z * 0.7 + 0.3).normalize();
    return m;
  }
  _precip(dt, cam, t) {
    const p = this.wx.precip;
    const rain = this.rain.obj, snow = this.snow.obj;
    const amountR = clamp(p, 0, 2), amountS = clamp(-p, 0, 1);
    rain.visible = amountR > 0.05; snow.visible = amountS > 0.05;
    if (rain.visible) {
      const u = this.rain.uniforms;
      u.uCam.value.copy(cam); u.uTime.value = t; u.uOpacity.value = 0.2 + 0.2 * Math.min(1, amountR);
      u.uWind.value = 2 + this.wx.wind * 5;
      rain.geometry.setDrawRange(0, Math.floor(this.rain.line ? (2600 * 2) * Math.min(1, amountR * 0.7 + 0.1) : 0));
    }
    if (snow.visible) {
      const u = this.snow.uniforms;
      u.uCam.value.copy(cam); u.uTime.value = t; u.uWind.value = 0.8 + this.wx.wind * 2;
      snow.geometry.setDrawRange(0, Math.floor(2200 * Math.min(1, amountS)));
    }
  }
  /** 0 (bright day) .. 1 (night) for machine lights, emissive etc. */
  getDarkness() { return this.darkness; }
  dispose() {
    this.scene.remove(this.dome, this.sun, this.sun.target, this.hemi, this.rain.obj, this.snow.obj);
    this.dome.geometry.dispose(); this.dome.material.dispose();
  }
}
