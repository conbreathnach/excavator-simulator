// DIGSITE - Excavator Simulator. Game bootstrap, state machine and main loop.
import * as THREE from 'three';
import { Settings, QUALITY, isMobile, probeGPU, pickQuality } from './settings.js';
import { Input } from './input.js';
import { AudioSys } from './audio.js';
import { UI } from './ui.js';
import { World } from './world.js';
import { CameraRig, CAM_MODES } from './camera.js';
import { Minimap } from './minimap.js';
import { ATTACHMENTS, TOOL_SIZES } from './attachments.js';
import { ADAPTERS, makeLoadout, normalizeLoadout } from './loadout.js';
import { MAPS, MAP_BY_ID } from './maps.js';
import { MATS, MAT } from './terrain-data.js';
import { G } from './machine-geom.js';
import { clamp, damp } from './util.js';
import { LIVERIES } from './machine-geom.js';

const LOAD_TIPS = [
  'Pull the arm in and curl the bucket at the same time for a clean, full scoop.',
  'Clay is tougher than topsoil, sand slumps at a shallow angle - read the ground.',
  'Digging below the water table floods the pit. Keep your trenches shallow near ponds.',
  'Park the truck bay on your swing side: less swing means more loads per hour.',
  'Hard ground, rock and pavement need the breaker or the ripper tooth.',
  'Use the dozer blade to push and level spoil heaps - lower it and drive forward.',
  'Set a benchmark with the ` key, then dig until the HUD says ON GRADE.',
  'Loose soil swells: a refilled trench will leave a mound of extra material.',
  'Flip the minimap to cut/fill view to see what you have dug (blue) or piled (orange).',
  'Boulders can be broken with the hammer, scooped with the thumb or moved with the grapple.',
];

class Game {
  constructor() {
    this.settings = new Settings();
    this.canvas = document.getElementById('game');
    this.state = 'boot';
    this.timeNow = 0;
    this.fps = 60;
    this.autoScale = 1;
    this.lowT = 0; this.highT = 0;
    this.ctl = null;
    this.menuT = 0;
    this.benchmark = null;
    this.dumpedFlag = false;
    this.driven = 0;
    this.statTimer = 0;
    this.lastStats = { dug: 0, earned: 0 };
    this.needsRebuild = false;
    this.autoLit = false;
    this.showFps = false;
    this.photo = false;
    this.init();
  }

  async init() {
    const S = this.settings;
    // first visit: choose a sensible graphics preset for this GPU (the player can change it in Settings)
    this.gpu = probeGPU();
    if (S.firstRun) { const pick = pickQuality(this.gpu); if (pick !== S.get('quality')) S.set('quality', pick); }
    const q = S.quality;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !!q.antialias, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x0b0d10);
    this.camera = new THREE.PerspectiveCamera(S.get('fov'), innerWidth / innerHeight, 0.07, 1600);
    this.rig = new CameraRig(this.camera, S);
    this.input = new Input(S, this.canvas);
    this.audio = new AudioSys(S);
    this.ui = new UI(this);
    this.minimap = new Minimap(this.ui.mini);
    this.ui.units = S.get('gameplay.units');
    if (isMobile) document.body.classList.add('touch');
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'play') this.pause(); });
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') document.body.classList.add('touch'); }, { passive: true });
    this.applyQuality(false);
    this.resize();
    // keep the backing store tidy
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ui.toast('Graphics context lost - reload the page', 'warn'); });
    window.__game = this;
    this.ui.show('loading');
    await this.loadWorld();
    this.toMenu(true);
    requestAnimationFrame((t) => this.loop(t));
  }

  // ------------------------------------------------------------ world loading
  async loadWorld(overrides = {}) {
    const S = this.settings;
    this.state = 'loading';
    this.ui.show('loading', false);
    this.ui.setLoading(0, 'Loading', LOAD_TIPS[(Math.random() * LOAD_TIPS.length) | 0]);
    if (this.world) { try { this.world.dispose(); } catch (e) { console.warn(e); } this.disposeScene(this.scene); }
    this.scene = new THREE.Scene();
    const mapId = overrides.map || S.get('map.id');
    const seed = overrides.seed != null ? overrides.seed : S.get('map.seed');
    const q = { ...S.quality, trucks: S.get('gameplay.trucks') };
    const world = new World(this.scene, this.renderer, q);
    this.world = null;
    const t0 = performance.now();
    await world.build(mapId, seed, { cls: S.get('machine.cls'), livery: S.get('machine.livery'), loadout: S.get('loadout') }, (p, m) => this.ui.setLoading(p, m));
    this.world = world;
    this.loaded = { map: mapId, seed, cls: S.get('machine.cls'), livery: S.get('machine.livery'), quality: S.get('quality') };
    // map defaults for time / weather unless the player overrides them
    const def = world.def;
    const tm = S.get('gameplay.timeMode');
    world.sky.setTime(tm === 'map' ? def.time : S.get('gameplay.timeOfDay'));
    world.sky.timeScale = +S.get('gameplay.timeScale') || 0;
    const wx = S.get('gameplay.weather');
    world.sky.setWeather(wx === 'map' ? def.weather : wx, true);
    world.sky.thunder = () => this.audio.thunder();
    world.trucks.enabled = S.get('gameplay.trucks');
    this.rig.setWorld(world);
    this.rig.setMode(0);
    this.rig.firstFrame = true;
    this.benchmark = null; this.driven = 0; this.dumpedFlag = false;
    this.lastStats = { dug: 0, earned: 0 };
    this.needsRebuild = false;
    this.ui.refreshLoadout(S.get('loadout'));
    this.buildMs = performance.now() - t0;
    this.minimap.version = -1; this.minimap.t = 1;          // redraw immediately for the new site
    this.applyQuality(false);
    // warm up the shaders so the first frames do not hitch
    try { this.renderer.compile(this.scene, this.camera); } catch (e) { /* ignore */ }
    this.ctl = null;
  }

  disposeScene(scene) {
    if (!scene) return;
    scene.traverse((o) => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
    this.renderer.renderLists && this.renderer.renderLists.dispose();
  }

  worldSummary() { const w = this.world; return w ? `${w.def.name} · seed ${w.seed} · ${w.machine.cls.name}` : ''; }

  // ----------------------------------------------------------------- settings
  /** The preset with the automatic "keep it smooth" reductions applied on top. */
  effectiveQuality() {
    const q = { ...this.settings.quality }, d = this.degrade | 0;
    if (d >= 1) { q.shadows = Math.min(q.shadows, 1); q.terrainShadows = false; q.decorDensity *= 0.7; q.grassRadius *= 0.7; }
    if (d >= 2) { q.shadows = 0; q.pebbleRadius *= 0.7; q.lod0 *= 0.8; q.lod1 *= 0.8; q.viewDist *= 0.8; }
    return q;
  }
  applyQuality(structural) {
    const S = this.settings;
    if (structural) this.degrade = 0;                 // the player picked a preset: start from it again
    const q = this.effectiveQuality();
    this.dprBase = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    this.applyRes();
    if (this.world) {
      const w = this.world;
      w.sky && w.sky.setQuality(q.shadows);
      if (w.tr) { w.tr.opts.lod0 = q.lod0; w.tr.opts.lod1 = q.lod1; w.tr.opts.viewDist = q.viewDist; w.tr.opts.castShadow = q.shadows > 0 && q.terrainShadows; }
      w.decor && w.decor.setQuality({ pebbleRadius: q.pebbleRadius, grassRadius: q.grassRadius, density: q.decorDensity });
    }
    if (structural && this.loaded && (this.loaded.quality !== S.get('quality'))) { this.needsRebuild = true; if (this.state !== 'menu') this.ui.toast('Quality applies fully on the next site load', 'info'); }
  }
  applyRes() {
    const S = this.settings;
    this.pixelRatio = Math.max(0.4, this.dprBase * S.get('resolution') * this.autoScale);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(innerWidth, innerHeight, false);
  }
  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.applyRes();
  }
  applyFov() { this.rig.fov = this.settings.get('fov'); }
  applyUiSettings() { this.ui.units = this.settings.get('gameplay.units'); this.showFps = !!this.settings.get('showFps'); }
  applyTrucks() { if (this.world) this.world.trucks.enabled = this.settings.get('gameplay.trucks'); }
  applyTimeScale() { if (this.world) this.world.sky.timeScale = +this.settings.get('gameplay.timeScale') || 0; }
  recolor() { this.needsRebuild = true; if (this.state !== 'menu') this.ui.toast('Paint applies when the next site loads', 'info'); }

  // ------------------------------------------------------------ state changes
  toMenu(first) {
    this.state = 'menu';
    this.input.gameActive = false;
    this.ui.stack.length = 0;
    this.ui.current = null;
    this.ui.show('menu', false);
    this.ui.hud.classList.add('hidden');
    this.ui.setTouchVisible(false);
    if (document.fullscreenElement && document.exitFullscreen && !first) { /* stay fullscreen */ }
  }
  async startGame() {
    const S = this.settings;
    // fullscreen on phones for a proper cab experience
    if (isMobile && document.documentElement.requestFullscreen && !document.fullscreenElement) {
      try { await document.documentElement.requestFullscreen(); if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* ignore */ }
    }
    this.audio.init();
    const want = { map: S.get('map.id'), seed: S.get('map.seed'), cls: S.get('machine.cls'), livery: S.get('machine.livery') };
    const l = this.loaded;
    if (!this.world || !l || l.map !== want.map || l.seed !== want.seed || l.cls !== want.cls || l.livery !== want.livery || this.needsRebuild) {
      await this.loadWorld();
    } else {
      this.resetMachine(true);
    }
    this.enterPlay(true);
  }
  enterPlay(fresh) {
    this.state = 'play';
    this.ui.hide();
    this.input.gameActive = true;
    this.ui.hud.classList.remove('hidden');
    const m = this.world.machine;
    if (fresh) {
      m.s.engineOn = false; m.s.rpm = 0; m.s.locked = false;
      this.engineTimer = 1.2;
      this.audio.engineStart();
      m.s.lights = 0;
      this.rig.setMode(0);
      this.ui.tipIndex = 0;
      this.ui.toast(`${this.world.def.name} · seed ${this.world.seed}`, 'info');
    }
    this.audio.applyVolumes();
    this.ui.setHint(this.input.lastDevice, m.attachment);
  }
  pause() { if (this.state !== 'play') return; if (this.photo) this.togglePhoto(false); this.ui.clearToasts(); this.state = 'pause'; this.input.gameActive = false; this.ui.show('pause'); this.audio.ui('open'); }
  resume() { if (this.state !== 'pause') return; this.ui.hide(); this.state = 'play'; this.input.gameActive = true; this.ui.hud.classList.remove('hidden'); this.audio.ui('close'); }
  openAttach() { if (this.state === 'play') { this.state = 'pause'; this.input.gameActive = false; } this.ui.show('attach'); }
  onBackAtRoot() {
    // Esc on the top level of a screen stack
    if (this.state === 'pause') this.resume();
    else if (this.ui.current === 'attach') this.resume();
  }
  onScreen(id) { /* hook */ }
  async restartWorld() {
    this.settings.set('map.seed', (Math.random() * 1e6) | 0);
    this.ui.refreshMaps && this.ui.refreshMaps();
    await this.loadWorld();
    this.enterPlay(true);
  }
  resetMachine(quiet) {
    const w = this.world, m = w.machine, s = m.s;
    s.swing = 0; s.boom = 0.38; s.arm = -1.6; s.bucket = -0.8; s.blade = 0.35;
    s.vL = s.vR = s.vBoom = s.vArm = s.vBucket = s.vSwing = 0; s.resist = 0;
    if (quiet) s.fuel = 1;                 // starting a session from the menu always begins with a full tank
    m.placeAt(w.spawn.x, w.spawn.z, w.spawn.yaw, w.hf);
    m.updateKinematics(); m.syncRoot();
    this.rig.firstFrame = true;
    if (!quiet) this.ui.toast('Machine reset to the work pad', 'info');
  }
  /** Swap the quick-coupler stack: any of adapter / tool / size. Spills the bucket load first. */
  changeLoadout(patch = {}, opts = {}) {
    const S = this.settings, w = this.world, m = w.machine;
    const cur = normalizeLoadout(S.get('loadout'));
    const next = normalizeLoadout({ ...cur, ...patch });
    const same = next.adapter === cur.adapter && next.tool === cur.tool && next.size === cur.size && m.attachment && m.attachment.loadout &&
      m.attachment.loadout.adapter === next.adapter && m.attachment.loadout.tool === next.tool && m.attachment.loadout.size === next.size;
    if (same) { if (opts.resume !== false) this.resume(); return; }
    // spill any load under the tool
    const dig = w.dig;
    if (dig.load.total > 0.001) {
      const v = new THREE.Vector3();
      m.attachment.tipWorld(v);
      w.hf.deposit(v.x, v.z, dig.load.total, dig.dominantMat());
      dig.clearLoad();
    }
    m.setAttachment(makeLoadout(next));
    m.updateKinematics(); m.syncRoot();
    S.set('loadout', next);
    this.audio.ui('coupler');
    if (!opts.quiet) {
      const def = ATTACHMENTS.find((a) => a.id === next.tool);
      this.ui.toast(`${def.icon}  ${m.attachment.name} fitted`, 'info');
    }
    this.ui.refreshLoadout(next);
    this.ui.setHint(this.input.lastDevice, m.attachment);
    if (opts.resume !== false) { this.resume(); this.input.gameActive = true; }
  }
  changeAttachment(id) { this.changeLoadout({ tool: id }); }
  cycleAdapter(dir) { const cur = normalizeLoadout(this.settings.get('loadout')); const i = ADAPTERS.findIndex((a) => a.id === cur.adapter); this.changeLoadout({ adapter: ADAPTERS[(i + dir + ADAPTERS.length) % ADAPTERS.length].id }, { resume: false }); }
  cycleSize(dir) { const cur = normalizeLoadout(this.settings.get('loadout')); this.changeLoadout({ size: Math.max(0, Math.min(TOOL_SIZES.length - 1, cur.size + dir)) }, { resume: false }); }
  setBenchmark() {
    const w = this.world; if (!w) return;
    const v = new THREE.Vector3(); w.machine.attachment.tipWorld(v);
    this.benchmark = v.y;
    this.ui.toast('Benchmark set - the HUD now shows cut / fill to this level', 'info');
    this.audio.ui('toggle');
  }
  clearBenchmark() { this.benchmark = null; this.ui.toast('Benchmark cleared', 'info'); }
  miniToggle() { this.minimap.toggleMode(); this.ui.toast(this.minimap.mode ? 'Minimap: cut / fill view' : 'Minimap: terrain view', 'info'); }
  miniZoom() { this.minimap.cycleZoom(); }

  // ----------------------------------------------------------------- main loop
  loop(t) {
    requestAnimationFrame((tt) => this.loop(tt));
    const now = t / 1000;
    let dt = Math.min(0.05, now - (this.timeNow || now));
    this.timeNow = now;
    if (dt <= 0) dt = 1 / 60;
    // fps + dynamic resolution
    this.fps += (1 / dt - this.fps) * 0.05;
    this.autoRes(dt);
    this.input.update(dt);
    this.frame(dt);
    this.input.endFrame();
  }

  autoRes(dt) {
    const S = this.settings;
    if (!S.get('autoRes') || this.state === 'loading') return;
    if (this.fps < 38) { this.lowT += dt; this.highT = 0; } else if (this.fps > 56) { this.highT += dt; this.lowT = 0; } else { this.lowT = 0; this.highT = 0; }
    if (this.lowT > 1.6 && this.autoScale > 0.5) { this.autoScale = Math.max(0.5, this.autoScale * 0.88); this.lowT = 0; this.applyRes(); }
    else if (this.highT > 5 && this.autoScale < 1) { this.autoScale = Math.min(1, this.autoScale * 1.06); this.highT = 0; this.applyRes(); }
    // the render scale is already at its floor and the frame rate is still poor: drop some effects a notch
    if (this.state === 'play' && !document.hidden && this.autoScale <= 0.56 && this.fps < 28) this.slowT = (this.slowT || 0) + dt; else this.slowT = 0;
    if (this.slowT > 6 && (this.degrade | 0) < 2) {
      this.degrade = (this.degrade | 0) + 1; this.slowT = 0; this.autoScale = 0.8;
      this.applyQuality(false);
      this.ui.toast('Reduced some effects to keep the game smooth', 'info');
    }
  }

  frame(dt) {
    const S = this.settings;
    const world = this.world;
    const input = this.input;
    if (!world) return;
    // UI navigation when a menu is open
    if (this.ui.current) {
      this.ui.handleNav(input.takeNav());
      if (input.take('pause') && this.state === 'pause') this.resume();
    }
    if (this.state === 'play') {
      this.play(dt);
    } else {
      // menus: world idles, camera orbits
      const idleDt = this.state === 'menu' ? dt : 0;
      this.menuCamera(idleDt);
      world.visuals(idleDt, this.camera.position, this.camera);
      if (this.state === 'menu') { world.update(0.016, ZERO, this.camera.position); world.events.length = 0; world.dig.events.length = 0; world.toasts.length = 0; }
      this.audioTick(dt, true);
      this.ui.updateHUD(dt, { hudVisible: false });
      this.ui.setTouchVisible(false);
    }
    this.render();
  }

  menuCamera(dt) {
    this.menuT += dt;
    const w = this.world, m = w.machine;
    const c = this.camera, p = m.root.position;
    const a = this.menuT * 0.1 + 0.6;
    const d = 15 * Math.max(0.8, m.S);
    c.position.set(p.x + Math.sin(a) * d, p.y + 5.4 * Math.max(0.8, m.S), p.z + Math.cos(a) * d);
    c.lookAt(p.x, p.y + 2.2 * m.S, p.z - 1);
    c.fov = 55; c.near = 0.25; c.updateProjectionMatrix();
    this.rig.camera.near = 0.25;
  }

  play(dt) {
    const S = this.settings;
    const world = this.world, input = this.input, m = world.machine, rig = this.rig;
    // ---- discrete actions
    if (input.take('photo')) this.togglePhoto();
    if (input.take('shot')) this.screenshot();
    if (input.take('pause')) { if (this.photo) this.togglePhoto(false); else { this.pause(); return; } }
    if (input.take('camera')) { rig.cycle(1); this.audio.ui('click'); }
    if (input.take('lights')) { m.s.lights = (m.s.lights + 1) % 3; this.autoLit = false; this.audio.ui('light'); this.ui.toast(['Lights off', 'Headlights', 'Headlights + work lights'][m.s.lights], 'info'); }
    if (input.take('engine')) this.toggleEngine();
    if (input.take('wipers')) { m.s.wipers = !m.s.wipers; this.audio.ui('light'); }
    if (input.take('beacon')) { m.s.beacon = !m.s.beacon; this.audio.ui('light'); }
    if (input.take('hud')) { S.set('gameplay.hud', !S.get('gameplay.hud')); }
    if (input.take('map')) this.miniToggle();
    if (input.take('attachMenu')) { this.openAttach(); return; }
    if (input.take('travelSpeed')) { m.s.travelHi = !m.s.travelHi; this.ui.toast(m.s.travelHi ? 'Travel speed: HIGH' : 'Travel speed: LOW', 'info'); }
    for (let i = 1; i <= 10; i++) if (input.take('attach' + i)) { const a = ATTACHMENTS[i - 1]; if (a) this.changeAttachment(a.id); }
    if (input.take('adapterPrev')) this.cycleAdapter(-1);
    if (input.take('adapterNext')) this.cycleAdapter(1);
    if (input.take('sizeDown')) this.cycleSize(-1);
    if (input.take('sizeUp')) this.cycleSize(1);
    if (input.keys.has('Backquote') && !this._bqd) { this._bqd = true; this.setBenchmark(); } else if (!input.keys.has('Backquote')) this._bqd = false;
    if (input.take('perf')) { this.showFps = !this.showFps; }
    // ---- engine start timer + easy start
    if (this.engineTimer > 0) { this.engineTimer -= dt; if (this.engineTimer <= 0 && m.s.fuel > 0.001) { m.s.engineOn = true; m.s.rpm = 400; } }
    const c = input.controls;
    if (!m.s.engineOn && !(this.engineTimer > 0) && m.s.fuel > 0.001 && S.get('gameplay.easyStart')) {
      const act = Math.abs(c.boom) + Math.abs(c.arm) + Math.abs(c.bucket) + Math.abs(c.swing) + Math.abs(c.trackL) + Math.abs(c.trackR);
      if (act > 0.3) { m.s.engineOn = true; m.s.rpm = 300; this.audio.engineStart(); this.engineTimer = 0.0; this.ui.toast('Engine started', 'info'); }
    }
    if (m.s.outOfFuel) { m.s.outOfFuel = false; this.audio.engineStop(); this.ui.toast('Out of fuel – refuel from the pause menu', 'warn'); }
    m.s.horn = !!c.horn;
    // ---- auto lights
    const dark = world.sky.getDarkness();
    if (S.get('gameplay.autoLights')) {
      if (dark > 0.45 && m.s.lights === 0) { m.s.lights = 2; this.autoLit = true; }
      else if (dark < 0.2 && this.autoLit && m.s.lights === 2) { m.s.lights = 0; this.autoLit = false; }
    }
    // ---- simulation
    const before = { x: m.s.x, z: m.s.z };
    world.update(dt, c, this.camera.position);
    this.driven += Math.hypot(m.s.x - before.x, m.s.z - before.z);
    // ---- camera
    rig.shake = (m.s.engineOn ? 0.12 : 0) + (world.dig.out.hammer ? 0.55 : 0) + world.dig.out.dig * 0.22 + Math.min(1, Math.abs(m.s.speed)) * 0.12 + (m.s.blocked > 0 ? 0.3 : 0);
    if (world.dig.out.hit > 0.3) rig.kick = Math.max(rig.kick, world.dig.out.hit * 0.9);
    rig.update(dt, m, input, world);
    this.camera.updateMatrixWorld(true);
    world.visuals(dt, this.camera.position, this.camera);
    // ---- feedback: rumble, audio, HUD
    this.feedback(dt);
    this.audioTick(dt, false);
    this.hud(dt);
    // consume world events
    world.events.length = 0;
    for (const t of world.toasts) this.ui.toast(t.text, t.kind);
    world.toasts.length = 0;
    // stats persistence
    this.statTimer += dt;
    if (this.statTimer > 15) { this.statTimer = 0; this.saveStats(); }
  }

  toggleEngine() {
    const m = this.world.machine;
    if (m.s.engineOn) { m.s.engineOn = false; this.audio.engineStop(); this.ui.toast('Engine off', 'info'); }
    else if (m.s.fuel <= 0.001) { this.audio.ui('error'); this.ui.toast('Out of fuel – refuel from the pause menu', 'warn'); }
    else { this.audio.engineStart(); this.engineTimer = 1.3; this.ui.toast('Starting engine…', 'info'); }
  }

  refuel() {
    const m = this.world.machine;
    if (m.s.fuel > 0.97) { this.ui.toast('The tank is already full', 'info'); return; }
    m.s.fuel = 1;
    this.resume();
    this.audio.ui('coupler');
    this.ui.toast('Refuelled – tank full', 'money');
  }

  togglePhoto(on = !this.photo) {
    this.photo = on;
    this.ui.setPhoto(on);
    if (on) this.ui.toast('Photo mode – press F2 (or tap ✕) to exit', 'info');
  }

  feedback(dt) {
    const w = this.world, o = w.dig.out, inp = this.input;
    if (o.hammer && inp.rumble) { if (o.hit > 0.5) inp.rumble(0.9, 0.5, 70); else inp.rumble(0.15, 0.1, 50); }
    else if (o.hard > 0.3) inp.rumble(0.7, 0.3, 80);
    else if (o.dig > 0.2) inp.rumble(0.12 + o.dig * 0.2, 0.18, 60);
    else if (w.machine.s.blocked > 0) inp.rumble(0.5, 0.2, 60);
    else if (w.machine.s.engineOn && Math.abs(w.machine.s.speed) > 0.3) inp.rumble(0.05, 0.08, 60);
  }

  audioTick(dt, idle) {
    if (!this.audio.ready) return;
    const w = this.world, m = w.machine, s = m.s, o = w.dig.out;
    const live = this.state === 'play';
    const ctl = this.input.controls;
    const demand = live ? Math.abs(ctl.boom) + Math.abs(ctl.arm) + Math.abs(ctl.bucket) + Math.abs(ctl.swing) * 0.6 + Math.abs(ctl.blade) * 0.4 + Math.abs(ctl.aux1) * 0.4 + Math.abs(ctl.aux2) * 0.4 : 0;
    const relief = live && s.engineOn && ((ctl.boom > 0.6 && s.boom >= G.boomMax - 0.01) || (ctl.boom < -0.6 && s.boom <= G.boomMin + 0.01) || (ctl.arm > 0.6 && s.arm >= G.armMax - 0.01) || (ctl.arm < -0.6 && s.arm <= G.armMin + 0.01) || (ctl.bucket > 0.6 && s.bucket >= G.bucketMax - 0.01) || (ctl.bucket < -0.6 && s.bucket <= G.bucketMin + 0.01));
    const dm = MATS[o.mat ?? MAT.DIRT];
    const tr = w.trucks;
    const cam = this.camera;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const sky = w.sky;
    const hornOn = live && s.horn;
    this.audio.update(dt, {
      engineOn: (live || this.state === 'menu') && s.engineOn, rpm: live || this.state === 'menu' ? s.rpm : s.rpm * 0.6, load: s.load, demand,
      swingV: live ? s.vSwing : 0, speedL: live ? s.vL : 0, speedR: live ? s.vR : 0, scale: m.S, reversing: live && (s.vL < -0.2 || s.vR < -0.2),
      dig: live ? o.dig : 0, digMat: dm ? dm.snd : 'soil', pour: live ? o.pour : 0, compact: live ? o.compact : 0, drill: live ? o.drill : 0, resist: s.resist, relief,
      horn: hornOn, inCab: this.rig.mode === 0, wind: sky.wx.wind, rain: Math.max(0, sky.wx.precip) * (sky.rain.obj.visible ? 1 : 0), night: sky.getDarkness() > 0.55,
      mapId: w.def.id, camPos: [cam.position.x, cam.position.y, cam.position.z], camRight: [right.x, right.y, right.z],
      truck: tr.active ? { active: true, x: tr.pos.x, z: tr.pos.z, speed: tr.speed } : null,
      events: live ? [...w.events, ...w.dig.events] : [],
    });
    // hammer hits need to be routed even though dig.events were already merged into world.events
  }

  hud(dt) {
    const S = this.settings, w = this.world, m = w.machine, s = m.s, dig = w.dig, hf = w.hf, input = this.input;
    const att = m.attachment;
    const tip = this._tip || (this._tip = new THREE.Vector3());
    att.tipWorld(tip);
    const orig = hf.origHeightAt(tip.x, tip.z);
    const def = ATTACHMENTS.find((a) => a.id === (att.toolId || att.id)) || {};
    const capacity = att.dig && att.dig.pours ? att.dig.capacity * m.S ** 3 : 0;
    const tr = w.trucks;
    let warn = '';
    if (!s.engineOn) warn = this.engineTimer > 0 ? 'STARTING…' : s.fuel <= 0.001 ? 'OUT OF FUEL - refuel from the pause menu' : 'ENGINE OFF - press ENTER / hold BACK';
    else if (s.slip > 0.5) warn = 'TOO STEEP';
    else if (Math.max(Math.abs(s.pitch), Math.abs(s.roll)) > 0.45) warn = 'TILT WARNING';
    else if (w._utilHit > 0) warn = 'UTILITY STRIKE';
    else if (s.blocked > 0 && Math.abs(s.speed) < 0.1) warn = 'BLOCKED';
    else if (s.fuel < 0.1) warn = 'LOW FUEL';
    const dev = input.lastDevice;
    document.body.classList.toggle('touch', dev === 'touch' || isMobile);
    const deg = ((-(s.yaw + s.swing) * 180) / Math.PI + 3600) % 360;
    const card = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
    const hudOn = S.get('gameplay.hud') && this.state !== 'menu' && this.state !== 'loading';
    this.ui.setHint(dev, att);
    this.ui.updateHUD(dt, {
      hudVisible: hudOn && !this.photo, attIcon: def.icon || '🪣', attName: att.name,
      fill: dig.load.total, fillCap: capacity, fillFrac: capacity > 0 ? dig.load.total / capacity : 0,
      dug: w.stats.dug, earned: w.stats.earned,
      truck: tr.active ? { fill: tr.fill, state: tr.state } : null,
      rpm: s.rpm, load: s.load, fuel: s.fuel, speed: s.speed, heading: `${card} ${Math.round(deg)}°`, pitch: s.pitch, roll: s.roll,
      toolDepth: tip.y - orig, toolAbs: tip.y, benchmark: this.benchmark, warn, cam: this.rig.mode,
      fps: this.showFps ? this.fps : null, res: this.pixelRatio.toFixed(2), tris: this.renderer.info.render.triangles,
      swingV: s.vSwing, loadFrac: capacity > 0 ? dig.load.total / capacity : 0, dumped: dig.out.pour > 0.1 || this.dumpedFlag, driven: this.driven,
    });
    if (dig.out.pour > 0.2) this.dumpedFlag = true;
    this.ui.setTouchVisible((dev === 'touch' || isMobile) && !this.photo, att);
    // monitor + minimap
    const clock = w.sky.clockString;
    m.updateMonitor(dt, { clock, bucketFill: capacity > 0 ? clamp(dig.load.total / capacity, 0, 1) : 0, attachment: att.name, depth: tip.y - orig, warn });
    if (hudOn) {
      this.minimap.update(dt, {
        hf, pal: w.tr.pal, machine: { x: s.x, z: s.z, yaw: s.yaw, swing: s.swing },
        truck: tr.active ? { x: tr.pos.x, z: tr.pos.z } : null, bay: w.ctx.truck.bay, zone: w.ctx.digZone,
      });
    }
  }

  saveStats() {
    const w = this.world; if (!w) return;
    const S = this.settings, st = S.get('stats');
    const dd = w.stats.dug - this.lastStats.dug, de = w.stats.earned - this.lastStats.earned;
    if (dd > 0 || de > 0) { st.dug += dd; st.earned += de; this.lastStats = { dug: w.stats.dug, earned: w.stats.earned }; S.set('stats', st); }
  }

  render() {
    const w = this.world;
    if (!w) return;
    this.renderer.render(this.scene, this.camera);
    if (this.shotPending) {
      // the drawing buffer is only guaranteed to hold the frame until the next task, so grab it right after rendering
      this.shotPending = false;
      try {
        this.canvas.toBlob((blob) => {
          if (!blob) return;
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `digsite-${w.def.id}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          this.ui.toast('Screenshot saved', 'info');
        }, 'image/png');
      } catch (e) { this.ui.toast('Screenshot failed', 'warn'); }
    }
  }

  screenshot() { this.shotPending = true; }

  // ------------------------------------------------------------- test hooks
  /** Advance the simulation without rendering (used by tests). */
  step(sec, ctl = {}, dt = 1 / 60) {
    const base = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null };
    const n = Math.round(sec / dt);
    for (let i = 0; i < n; i++) this.world.update(dt, Object.assign({}, base, ctl), this.camera.position);
  }
}

const ZERO = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null };

new Game();
