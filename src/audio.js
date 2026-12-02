// Fully procedural audio (WebAudio): engine, hydraulics, tracks, digging, impacts, horn, weather and ambience.
import { clamp, lerp } from './util.js';

const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;

export class AudioSys {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.ok = !!AC;
    this.ready = false;
    this.v = { master: 0.8, engine: 1, effects: 1, ambient: 0.7 };
    this.state = { engineOn: false };
    this.nextBeep = 0;
    this.birdT = 3;
    this.hitCount = 0;
    this.lastHit = 0;
    this.starting = 0;
    this.startT = 0;
    this.camRight = [1, 0, 0];
    this.camPos = [0, 0, 0];
    this.inCab = true;
    this.cab = 1;
  }

  /** Must be called from a user gesture. */
  init() {
    if (!this.ok || this.ctx) { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new AC({ latencyHint: 'interactive' });
    } catch (e) { this.ok = false; return; }
    const c = this.ctx;
    this.master = c.createGain();
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 5; this.comp.attack.value = 0.005; this.comp.release.value = 0.2;
    this.master.connect(this.comp); this.comp.connect(c.destination);
    // buses
    this.engineBus = c.createGain(); this.fxBus = c.createGain(); this.ambBus = c.createGain(); this.uiBus = c.createGain();
    // cab muffling on exterior content
    this.cabLP = c.createBiquadFilter(); this.cabLP.type = 'lowpass'; this.cabLP.frequency.value = 3800; this.cabLP.Q.value = 0.5;
    this.engLP = c.createBiquadFilter(); this.engLP.type = 'lowpass'; this.engLP.frequency.value = 2200; this.engLP.Q.value = 0.4;
    this.engineBus.connect(this.engLP); this.engLP.connect(this.master);
    this.fxBus.connect(this.cabLP); this.ambBus.connect(this.cabLP); this.cabLP.connect(this.master);
    this.uiBus.connect(this.master);
    this.noise = this._noiseBuffer(2.5);
    this.pinkish = this._noiseBuffer(3.1, true);
    this._buildEngine();
    this._buildHydraulics();
    this._buildTracks();
    this._buildDig();
    this._buildAmbient();
    this._buildHorn();
    this.applyVolumes();
    this.ready = true;
    if (c.state === 'suspended') c.resume();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const a = this.settings.get('audio');
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(a.master * 0.9, t, 0.05);
    this.engineBus.gain.setTargetAtTime(a.engine * 0.9, t, 0.05);
    this.fxBus.gain.setTargetAtTime(a.effects, t, 0.05);
    this.ambBus.gain.setTargetAtTime(a.ambient, t, 0.05);
    this.uiBus.gain.setTargetAtTime(a.effects, t, 0.05);
  }

  _noiseBuffer(sec, brown = false) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; } else d[i] = w;
    }
    return b;
  }
  _src(buf, loop = true) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf; s.loop = loop;
    s.loopStart = 0; s.loopEnd = buf.duration;
    return s;
  }
  _gain(v = 0, dest = null) { const g = this.ctx.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; }
  _filter(type, f, q = 1, dest = null) { const x = this.ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; if (dest) x.connect(dest); return x; }

  // ------------------------------------------------------------------ engine
  _buildEngine() {
    const c = this.ctx;
    this.eng = {};
    const out = this._gain(0, this.engineBus);
    this.eng.out = out;
    // low rumble: saw + sub square through lowpass
    const lp = this._filter('lowpass', 320, 0.8, out);
    const saw = c.createOscillator(); saw.type = 'sawtooth';
    const sub = c.createOscillator(); sub.type = 'square';
    const g1 = this._gain(0.34, lp), g2 = this._gain(0.2, lp);
    saw.connect(g1); sub.connect(g2);
    // second harmonic bark
    const saw2 = c.createOscillator(); saw2.type = 'sawtooth';
    const g3 = this._gain(0.1, lp); saw2.connect(g3);
    // clatter: noise through bandpass, amplitude-pulsed at firing frequency
    const nz = this._src(this.noise);
    const bp = this._filter('bandpass', 950, 1.4, null);
    const pulse = this._gain(0.0, out);
    nz.connect(bp); bp.connect(pulse);
    const lfo = c.createOscillator(); lfo.type = 'sawtooth';
    const lfoG = this._gain(0.28, pulse.gain);
    lfo.connect(lfoG);
    pulse.gain.value = 0.28;
    // turbo whine
    const whine = c.createOscillator(); whine.type = 'sine';
    const wg = this._gain(0, out); whine.connect(wg);
    // intake / exhaust hiss
    const hiss = this._src(this.noise);
    const hbp = this._filter('highpass', 2500, 0.5, null);
    const hg = this._gain(0, out);
    hiss.connect(hbp); hbp.connect(hg);
    saw.start(); sub.start(); saw2.start(); nz.start(); lfo.start(); whine.start(); hiss.start();
    Object.assign(this.eng, { saw, sub, saw2, lp, bp, pulse, lfo, whine, wg, hg, g1, g2 });
    this.rpmSmooth = 0;
  }

  // --------------------------------------------------------------- hydraulics
  _buildHydraulics() {
    const c = this.ctx;
    const out = this._gain(0, this.fxBus);
    const nz = this._src(this.pinkish);
    const bp = this._filter('bandpass', 900, 2.2, out);
    nz.connect(bp);
    const whine = c.createOscillator(); whine.type = 'triangle';
    const wg = this._gain(0, out);
    whine.connect(wg);
    const sw = c.createOscillator(); sw.type = 'sawtooth';
    const swLP = this._filter('lowpass', 220, 1, null);
    const swG = this._gain(0, out);
    sw.connect(swLP); swLP.connect(swG);
    // relief valve screech
    const rel = c.createOscillator(); rel.type = 'sine';
    const relG = this._gain(0, out);
    const relLFO = c.createOscillator(); relLFO.frequency.value = 9;
    const relLG = this._gain(40, rel.frequency);
    relLFO.connect(relLG);
    rel.connect(relG);
    nz.start(); whine.start(); sw.start(); rel.start(); relLFO.start();
    this.hyd = { out, bp, whine, wg, sw, swG, relG, rel };
    this.hyd.out.gain.value = 0;
  }

  // -------------------------------------------------------------------- tracks
  _buildTracks() {
    const c = this.ctx;
    const out = this._gain(0, this.fxBus);
    const rumble = this._src(this.pinkish);
    const rlp = this._filter('lowpass', 420, 0.7, null);
    const rg = this._gain(0, out);
    rumble.connect(rlp); rlp.connect(rg);
    // clank: noise through bandpass, pulsed by lfo at pad rate
    const nz = this._src(this.noise);
    const bp = this._filter('bandpass', 1500, 2, null);
    const cg = this._gain(0, out);
    nz.connect(bp); bp.connect(cg);
    const lfo = c.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 8;
    const lg = this._gain(0, cg.gain);
    lfo.connect(lg);
    const squeal = c.createOscillator(); squeal.type = 'sawtooth'; squeal.frequency.value = 2100;
    const sbp = this._filter('bandpass', 2100, 8, null);
    const sg = this._gain(0, out);
    squeal.connect(sbp); sbp.connect(sg);
    rumble.start(); nz.start(); lfo.start(); squeal.start();
    this.trk = { out, rg, cg, lg, lfo, bp, sg, squeal, sbp };
  }

  // ------------------------------------------------------------------ digging
  _buildDig() {
    const c = this.ctx;
    const out = this._gain(0, this.fxBus);
    const nz = this._src(this.noise);
    const bp = this._filter('bandpass', 900, 0.9, null);
    const lp = this._filter('lowpass', 5000, 0.5, out);
    nz.connect(bp); bp.connect(lp);
    const g = this._gain(0, null); // gain stage after filters
    bp.disconnect(); bp.connect(g); g.connect(lp);
    // crunch: sparse impulses
    const imp = this._src(this._impulseBuffer(1.7));
    const ibp = this._filter('bandpass', 1800, 1.1, null);
    const ig = this._gain(0, out);
    imp.connect(ibp); ibp.connect(ig);
    // pour: lowpassed noise + impulses
    const pn = this._src(this.pinkish);
    const plp = this._filter('lowpass', 1100, 0.7, null);
    const pg = this._gain(0, out);
    pn.connect(plp); plp.connect(pg);
    const imp2 = this._src(this._impulseBuffer(2.3, 0.01));
    const ip = this._filter('lowpass', 700, 0.8, pg);
    imp2.connect(ip);
    // hammer/aux buzz bed (compactor, auger)
    const buzz = c.createOscillator(); buzz.type = 'sawtooth'; buzz.frequency.value = 38;
    const blp = this._filter('lowpass', 500, 1, null);
    const bg = this._gain(0, out);
    buzz.connect(blp); blp.connect(bg);
    nz.start(); imp.start(); pn.start(); imp2.start(); buzz.start();
    this.dig = { out, bp, lp, g, ig, ibp, pg, plp, bg, buzz };
  }
  _impulseBuffer(sec, density = 0.004) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) if (Math.random() < density * (density < 0.01 ? 1 : 0.5) * 8) d[i] = (Math.random() * 2 - 1) * (0.3 + Math.random());
    return b;
  }

  // ------------------------------------------------------------------ ambient
  _buildAmbient() {
    const c = this.ctx;
    const out = this._gain(1, this.ambBus);
    const wind = this._src(this.pinkish);
    const wbp = this._filter('bandpass', 500, 0.6, null);
    const wg = this._gain(0, out);
    wind.connect(wbp); wbp.connect(wg);
    const wl = c.createOscillator(); wl.frequency.value = 0.13;
    const wlg = this._gain(0.0, wg.gain); wl.connect(wlg);
    const rain = this._src(this.noise);
    const rhp = this._filter('highpass', 1800, 0.5, null);
    const rlp = this._filter('lowpass', 9000, 0.5, null);
    const rg = this._gain(0, out);
    rain.connect(rhp); rhp.connect(rlp); rlp.connect(rg);
    const surf = this._src(this.pinkish);
    const slp = this._filter('lowpass', 600, 0.7, null);
    const sg = this._gain(0, out);
    surf.connect(slp); slp.connect(sg);
    const sl = c.createOscillator(); sl.frequency.value = 0.09;
    const slg = this._gain(0, sg.gain); sl.connect(slg);
    const hum = c.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 52;
    const hlp = this._filter('lowpass', 160, 0.7, null);
    const hg = this._gain(0, out);
    hum.connect(hlp); hlp.connect(hg);
    wind.start(); wl.start(); rain.start(); surf.start(); sl.start(); hum.start();
    this.amb = { out, wbp, wg, wlg, rg, sg, slg, hg };
  }

  _buildHorn() {
    const c = this.ctx;
    const out = this._gain(0, this.fxBus);
    const lp = this._filter('lowpass', 1900, 0.6, out);
    for (const f of [330, 415]) {
      const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const g = this._gain(0.22, lp); o.connect(g); o.start();
    }
    this.horn = { out };
  }

  // -------------------------------------------------------------- one-shots
  _pan(x, z, dest, out) {
    // returns a node chain input for positional one-shots
    const c = this.ctx;
    if (x == null) return dest;
    const dx = x - this.camPos[0], dz = z - this.camPos[2];
    const d = Math.hypot(dx, dz) + 0.001;
    const p = this._p || (this._p = c.createStereoPanner ? c.createStereoPanner() : null);
    const g = c.createGain();
    g.gain.value = 1 / (1 + d * 0.06);
    if (c.createStereoPanner) {
      const sp = c.createStereoPanner();
      sp.pan.value = clamp((dx * this.camRight[0] + dz * this.camRight[2]) / d, -1, 1) * 0.8;
      g.connect(sp); sp.connect(dest);
    } else g.connect(dest);
    return g;
  }
  _tone(freq, type, dur, vol, dest, opts = {}) {
    const c = this.ctx, t = c.currentTime + (opts.delay || 0);
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(Math.max(1, opts.to), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + (opts.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }
  _burst(dur, vol, dest, fType = 'bandpass', f = 1500, q = 1, opts = {}) {
    const c = this.ctx, t = c.currentTime + (opts.delay || 0);
    const s = c.createBufferSource(); s.buffer = this.noise;
    const flt = c.createBiquadFilter(); flt.type = fType; flt.frequency.setValueAtTime(f, t); if (opts.to) flt.frequency.exponentialRampToValueAtTime(opts.to, t + dur); flt.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(flt); flt.connect(g); g.connect(dest);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }

  ui(kind = 'click') {
    if (!this.ready) return;
    const b = this.uiBus;
    if (kind === 'click') this._tone(900, 'sine', 0.05, 0.12, b, { to: 600 });
    else if (kind === 'toggle') { this._tone(660, 'square', 0.05, 0.06, b); this._tone(990, 'square', 0.06, 0.06, b, { delay: 0.05 }); }
    else if (kind === 'error') this._tone(200, 'sawtooth', 0.18, 0.12, b, { to: 120 });
    else if (kind === 'open') { this._tone(520, 'sine', 0.08, 0.1, b, { to: 780 }); }
    else if (kind === 'close') { this._tone(780, 'sine', 0.08, 0.1, b, { to: 520 }); }
    else if (kind === 'money') { this._tone(988, 'triangle', 0.1, 0.12, b); this._tone(1319, 'triangle', 0.22, 0.12, b, { delay: 0.09 }); }
    else if (kind === 'coupler') { this._burst(0.12, 0.35, b, 'bandpass', 600, 1); this._tone(140, 'square', 0.1, 0.18, b, { to: 90 }); this._tone(120, 'square', 0.1, 0.18, b, { to: 80, delay: 0.18 }); this._burst(0.35, 0.18, b, 'highpass', 3500, 0.6, { delay: 0.3 }); }
    else if (kind === 'light') { this._tone(300, 'square', 0.04, 0.1, b); }
  }

  clang(power = 1, x = null, z = null) {
    if (!this.ready) return;
    const out = this._pan(x, z, this.fxBus);
    this._burst(0.06, 0.5 * power, out, 'highpass', 2500, 0.7);
    for (const [f, v, d] of [[640, 0.3, 0.5], [1280, 0.2, 0.4], [2050, 0.14, 0.3], [3300, 0.08, 0.2]]) this._tone(f * (1 + Math.random() * 0.02), 'sine', d * (0.5 + power * 0.5), v * power, out);
  }
  hammerHit(power = 1, x = null, z = null) {
    if (!this.ready) return;
    const out = this._pan(x, z, this.fxBus);
    this._tone(95, 'sine', 0.16, 0.75 * power, out, { to: 40 });
    this._burst(0.07, 0.6 * power, out, 'bandpass', 2400, 1.1);
    if (power > 0.5) { for (const [f, v] of [[1750, 0.12], [2780, 0.09], [4150, 0.06]]) this._tone(f, 'sine', 0.14, v * power, out); }
    this._burst(0.12, 0.3 * power, out, 'lowpass', 600, 0.7, { delay: 0.02 });
  }
  bodyHit(kind, v, x, z) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHit < 0.03) return;
    this.lastHit = now;
    const vol = clamp(v / 9, 0.08, 0.9);
    const out = this._pan(x, z, this.fxBus);
    if (kind === 'barrel') { this._tone(210, 'sine', 0.25, 0.35 * vol, out, { to: 150 }); this._burst(0.05, 0.3 * vol, out, 'bandpass', 1600, 1.4); this._tone(430, 'sine', 0.18, 0.15 * vol, out); }
    else if (kind === 'crate') { this._burst(0.07, 0.55 * vol, out, 'bandpass', 800, 1.2); this._tone(150, 'sine', 0.1, 0.25 * vol, out, { to: 90 }); }
    else if (kind === 'log' || kind === 'bale') { this._tone(85, 'sine', 0.2, 0.5 * vol, out, { to: 55 }); this._burst(0.08, 0.3 * vol, out, 'lowpass', 500, 0.8); }
    else if (kind && kind.startsWith('pipe')) { this._tone(kind === 'pipeS' ? 520 : 170, 'sine', 0.3, 0.4 * vol, out, { to: kind === 'pipeS' ? 480 : 120 }); this._burst(0.05, 0.3 * vol, out, 'bandpass', 2000, 1); }
    else if (kind === 'cone') this._tone(700, 'triangle', 0.05, 0.12 * vol, out);
    else { this._tone(110, 'sine', 0.12, 0.5 * vol, out, { to: 60 }); this._burst(0.06, 0.45 * vol, out, 'bandpass', 1400, 0.9); this._burst(0.04, 0.2 * vol, out, 'highpass', 3000, 0.7); }
  }
  rockBreak(size = 0.5, x = null, z = null) {
    if (!this.ready) return;
    const out = this._pan(x, z, this.fxBus);
    this._tone(70, 'sine', 0.35, 0.9, out, { to: 30 });
    this._burst(0.4, 0.7, out, 'bandpass', 1200, 0.7, { to: 400 });
    this._burst(0.25, 0.4, out, 'highpass', 2800, 0.6);
  }
  truckHorn(dur = 0.7) {
    if (!this.ready) return;
    const out = this.fxBus;
    for (const f of [190, 237]) this._tone(f, 'sawtooth', dur, 0.2, out, { attack: 0.03 });
  }
  thunder() {
    if (!this.ready) return;
    this._burst(3.5, 0.9, this.ambBus, 'lowpass', 400, 0.6, { to: 80 });
    this._burst(2.0, 0.5, this.ambBus, 'bandpass', 160, 0.8, { delay: 0.2 });
  }
  grab() { if (this.ready) { this._tone(260, 'square', 0.08, 0.2, this.fxBus, { to: 150 }); this._burst(0.12, 0.3, this.fxBus, 'bandpass', 900, 1); } }
  release() { if (this.ready) this._burst(0.1, 0.2, this.fxBus, 'bandpass', 500, 1); }
  splash(x, z) { if (this.ready) this._burst(0.5, 0.35, this._pan(x, z, this.fxBus), 'bandpass', 1100, 0.7, { to: 500 }); }
  chip(v, x, z) { if (this.ready && Math.random() < 0.5) this._tone(1400 + Math.random() * 1600, 'triangle', 0.04, 0.05 * clamp(v / 6, 0.2, 1), this._pan(x, z, this.fxBus)); }

  engineStart() {
    if (!this.ready) return;
    this.starting = 1.5;
    const c = this.ctx, t = c.currentTime;
    // starter motor whirr + crank
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t); o.frequency.linearRampToValueAtTime(150, t + 1.2);
    const f = this._filter('lowpass', 900, 0.8, null), g = this._gain(0, this.engineBus);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.35, t + 0.1); g.gain.linearRampToValueAtTime(0.0001, t + 1.3);
    o.connect(f); f.connect(g); o.start(t); o.stop(t + 1.4);
    this._burst(1.1, 0.12, this.engineBus, 'bandpass', 1800, 1.2);
  }
  engineStop() { if (this.ready) { this._burst(0.2, 0.2, this.fxBus, 'lowpass', 400, 1); } }

  // ------------------------------------------------------------------- update
  /**
   * @param {number} dt
   * @param {object} s state: engineOn, rpm(0..2200), load, demand, swingV, speedL, speedR, dig, digMat, pour, hammer, drill, compact,
   *                  resistBlock, inCab, wind, rain, snow, night, mapId, horn, cam{pos,right}, events[]
   */
  update(dt, s) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    if (c.state === 'suspended') c.resume();
    this.camPos = s.camPos || this.camPos;
    this.camRight = s.camRight || this.camRight;
    // cab muffling
    const cabT = s.inCab ? 1 : 0;
    this.cab += (cabT - this.cab) * (1 - Math.exp(-6 * dt));
    this.cabLP.frequency.setTargetAtTime(lerp(14000, 3600, this.cab), t, 0.1);
    this.engLP.frequency.setTargetAtTime(lerp(9000, 1500 + (s.rpm || 0) * 0.5, this.cab), t, 0.1);
    // ---- engine
    const E = this.eng;
    let rpm = s.engineOn ? s.rpm : 0;
    if (this.starting > 0) { this.starting -= dt; rpm = Math.min(rpm, 250 + (1.5 - this.starting) * 420); if (this.starting < 0.35) rpm = Math.max(rpm, s.rpm * (1 - this.starting / 0.35)); }
    this.rpmSmooth += (rpm - this.rpmSmooth) * (1 - Math.exp(-8 * dt));
    const r = this.rpmSmooth;
    const f0 = Math.max(8, (r / 60) * 3);
    const run = r > 120 ? 1 : 0;
    const lo = clamp((r - 120) / 800, 0, 1);
    E.saw.frequency.setTargetAtTime(f0, t, 0.03); E.sub.frequency.setTargetAtTime(f0 * 0.5, t, 0.03); E.saw2.frequency.setTargetAtTime(f0 * 2.01, t, 0.03);
    E.lfo.frequency.setTargetAtTime(f0, t, 0.03);
    E.lp.frequency.setTargetAtTime(180 + r * 0.22 + s.load * 220, t, 0.06);
    E.bp.frequency.setTargetAtTime(700 + r * 0.45, t, 0.06);
    E.out.gain.setTargetAtTime(run * (0.22 + 0.2 * lo + 0.1 * (s.load || 0)), t, 0.08);
    E.whine.frequency.setTargetAtTime(380 + r * 0.9, t, 0.1);
    E.wg.gain.setTargetAtTime(run * clamp((s.load || 0) - 0.25, 0, 1) * 0.035, t, 0.1);
    E.hg.gain.setTargetAtTime(run * (0.01 + (s.load || 0) * 0.03), t, 0.1);
    // ---- hydraulics
    const H = this.hyd;
    const dm = clamp(s.demand || 0, 0, 2);
    H.out.gain.setTargetAtTime(run ? Math.min(0.5, dm * 0.3) : 0, t, 0.05);
    H.bp.frequency.setTargetAtTime(500 + dm * 700 + (s.resist || 0) * 300, t, 0.05);
    H.wg.gain.setTargetAtTime(run ? clamp(dm, 0, 1) * 0.05 : 0, t, 0.06);
    H.whine.frequency.setTargetAtTime(620 + dm * 520, t, 0.06);
    H.swG.gain.setTargetAtTime(run ? clamp(Math.abs(s.swingV || 0) * 0.35, 0, 0.3) : 0, t, 0.08);
    H.sw.frequency.setTargetAtTime(48 + Math.abs(s.swingV || 0) * 26, t, 0.08);
    H.relG.gain.setTargetAtTime(s.relief ? 0.035 : 0, t, 0.02);
    // ---- tracks
    const T = this.trk;
    const sp = Math.max(Math.abs(s.speedL || 0), Math.abs(s.speedR || 0));
    const spd = clamp(sp / 1.5, 0, 1);
    T.rg.gain.setTargetAtTime(run ? spd * 0.55 : 0, t, 0.08);
    T.cg.gain.setTargetAtTime(0, t, 0.01);
    T.lg.gain.setTargetAtTime(run ? spd * 0.35 : 0, t, 0.08);
    T.lfo.frequency.setTargetAtTime(Math.max(1, sp / (0.19 * (s.scale || 1))) * 0.5, t, 0.1);
    T.bp.frequency.setTargetAtTime(1000 + spd * 900, t, 0.1);
    const turning = Math.abs((s.speedL || 0) - (s.speedR || 0)) / 1.5;
    T.sg.gain.setTargetAtTime(run ? clamp(turning - 0.4, 0, 1) * 0.04 : 0, t, 0.1);
    T.squeal.frequency.setTargetAtTime(1900 + turning * 500, t, 0.1);
    // reverse alarm
    if (s.reversing && t > this.nextBeep) { this._tone(1000, 'sine', 0.22, 0.16, this.fxBus); this.nextBeep = t + 0.72; }
    // ---- digging
    const D = this.dig;
    const mat = s.digMat || 'soil';
    const prof = { soil: [700, 0.9, 4200], clay: [420, 0.8, 2500], sand: [2600, 0.6, 7500], gravel: [1600, 1.1, 6500], rock: [1300, 1.4, 8000], mud: [350, 0.7, 1800], snow: [1900, 0.5, 5200], asphalt: [1400, 1.2, 6500], concrete: [1500, 1.3, 7000] }[mat] || [800, 0.9, 4000];
    D.bp.frequency.setTargetAtTime(prof[0], t, 0.08); D.bp.Q.value = prof[1]; D.lp.frequency.setTargetAtTime(prof[2], t, 0.08);
    const dg = clamp(s.dig || 0, 0, 1);
    D.g.gain.setTargetAtTime(dg * 0.6 * (0.6 + 0.4 * (s.speedBoost || 1)), t, 0.04);
    D.ig.gain.setTargetAtTime(dg * (mat === 'gravel' || mat === 'rock' ? 0.8 : 0.25), t, 0.05);
    D.pg.gain.setTargetAtTime(clamp(s.pour || 0, 0, 1) * 0.6, t, 0.05);
    D.bg.gain.setTargetAtTime(((s.compact || 0) * 0.35 + (s.drill || 0) * 0.3 + (s.hammerOn || 0) * 0.0), t, 0.05);
    D.buzz.frequency.setTargetAtTime(s.compact ? 46 : 28 + (s.drill || 0) * 18, t, 0.1);
    // ---- horn
    this.horn.out.gain.setTargetAtTime(s.horn ? 0.5 : 0, t, 0.015);
    // ---- ambience
    const A = this.amb;
    const wind = clamp((s.wind || 0.2) * (s.windMul ?? 1), 0, 1.3);
    A.wg.gain.setTargetAtTime(0.06 + wind * 0.12, t, 0.5);
    A.wlg.gain.setTargetAtTime(0.03 + wind * 0.06, t, 0.5);
    A.wbp.frequency.setTargetAtTime(380 + wind * 500, t, 0.5);
    A.rg.gain.setTargetAtTime(clamp(s.rain || 0, 0, 1.2) * 0.22, t, 0.4);
    const coast = s.mapId === 'coast';
    A.sg.gain.setTargetAtTime(coast ? 0.12 : 0, t, 0.5); A.slg.gain.setTargetAtTime(coast ? 0.08 : 0, t, 0.5);
    A.hg.gain.setTargetAtTime(s.mapId === 'city' ? 0.06 : 0, t, 0.5);
    // birds / crickets
    this.birdT -= dt;
    if (this.birdT <= 0) {
      this.birdT = 1.5 + Math.random() * 5;
      const lush = ['countryside', 'forest', 'coast'].includes(s.mapId);
      if (lush && !s.night && !(s.rain > 0.3)) {
        const f = 2400 + Math.random() * 1800, n = 2 + ((Math.random() * 4) | 0);
        for (let i = 0; i < n; i++) this._tone(f * (1 + i * 0.06 * (Math.random() - 0.3)), 'sine', 0.07, 0.035, this._pan((s.camPos ? s.camPos[0] : 0) + (Math.random() - 0.5) * 60, (s.camPos ? s.camPos[2] : 0) + (Math.random() - 0.5) * 60, this.ambBus), { delay: i * 0.09, to: f * 1.3 });
      } else if (s.night && lush) {
        for (let i = 0; i < 6; i++) this._tone(4300, 'sine', 0.03, 0.012, this.ambBus, { delay: i * 0.045 });
      }
    }
    // truck
    const tr = s.truck;
    if (tr && tr.active) {
      this._truckT = (this._truckT || 0) - dt;
      if (this._truckT <= 0) {
        this._truckT = 0.11;
        const d = Math.hypot(tr.x - this.camPos[0], tr.z - this.camPos[2]);
        const v = clamp(1 - d / 90, 0, 1);
        if (v > 0.02) this._tone(46 + tr.speed * 3, 'sawtooth', 0.16, 0.18 * v, this._pan(tr.x, tr.z, this.fxBus), { attack: 0.02 });
      }
    }
    // events
    let n = 0;
    for (const e of s.events || []) {
      if (n++ > 24) break;
      switch (e.type) {
        case 'hit': this.hammerHit(e.power, e.x, e.z); break;
        case 'clang': this.clang(e.power, e.x, e.z); break;
        case 'bodyhit': this.bodyHit(e.kind, e.v, e.x, e.z); break;
        case 'rockbreak': this.rockBreak(e.size, e.x, e.z); break;
        case 'grab': this.grab(); break;
        case 'release': this.release(); break;
        case 'chip': this.chip(e.v, e.x, e.z); break;
        case 'truckfull': this.truckHorn(); this.ui('money'); break;
      }
    }
  }
}
