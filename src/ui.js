// DOM UI: menus, settings, HUD, toasts, tips and on-screen touch controls.
import { MAPS } from './maps.js';
import { ATTACHMENTS, TOOL_SIZES } from './attachments.js';
import { ADAPTERS } from './adapters.js';
import { MACHINES, LIVERIES } from './machine-geom.js';
import { WEATHER_LIST } from './sky.js';
import { CAM_MODES } from './camera.js';
import { isMobile, QUALITY } from './settings.js';
import { clamp } from './util.js';

const $ = (sel, el = document) => el.querySelector(sel);
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const k of Object.keys(attrs)) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}

// Onboarding tips; the wording follows the active input device and the lever pattern (ISO / SAE).
export const TIPS = [
  { id: 'engine', text: () => 'Engine idling. Move the levers to work the machine.', done: () => true, auto: 6 },
  { id: 'swing', text: (dev) => (dev === 'touch' ? 'Push the LEFT pad sideways to swing the cab. Try it!' : dev === 'gamepad' ? 'Push the LEFT stick sideways to swing the cab. Try it!' : 'Press A / D to swing the cab left and right. Try it!'),
    done: (c, d) => Math.abs(d.swingV) > 0.3 },
  { id: 'boom', text: (dev, sae) => (dev === 'touch' ? `Lower the boom: push the ${sae ? 'LEFT' : 'RIGHT'} pad up until the bucket touches the ground.`
    : dev === 'gamepad' ? `Lower the boom: push the ${sae ? 'LEFT' : 'RIGHT'} stick forward until the bucket touches the ground.`
      : `Lower the boom with ${sae ? 'W' : '↑'} until the bucket touches the ground.`), done: (c, d) => d.toolDepth < 0.4 },
  { id: 'dig', text: (dev, sae) => (dev === 'touch' ? `Dig! Pull the ${sae ? 'RIGHT' : 'LEFT'} pad down and curl the bucket (RIGHT pad left) at the same time.`
    : dev === 'gamepad' ? `Dig! Pull the ${sae ? 'RIGHT' : 'LEFT'} stick back and curl the bucket (RIGHT stick left) at the same time.`
      : `Dig! Pull the arm in (${sae ? '↓' : 'S'}) and curl the bucket (←) at the same time.`), done: (c, d) => d.loadFrac > 0.25 },
  { id: 'dump', text: (dev, sae) => (dev === 'touch' ? `Raise the boom (${sae ? 'LEFT' : 'RIGHT'} pad down), swing over the truck or a heap, then uncurl the bucket (RIGHT pad right) to dump.`
    : dev === 'gamepad' ? `Raise the boom (${sae ? 'LEFT' : 'RIGHT'} stick back), swing over the truck or a heap, then uncurl the bucket (RIGHT stick right) to dump.`
      : `Raise the boom (${sae ? 'S' : '↓'}), swing over the truck or a heap (A / D), then uncurl the bucket (→) to dump.`), done: (c, d) => d.dumped },
  { id: 'drive', text: (dev) => (dev === 'touch' ? 'Tap DIG to turn the pads into track pedals, push both up to drive. 🔧 opens the attachments.'
    : dev === 'gamepad' ? 'Drive with the track pedals: LT / RT (one per track, LB / RB reverse). Hold Y for the attachment menu.'
      : 'Drive with the track pedals: Q / E (Z / C reverse), or hold Shift + WASD. Tab opens the attachment menu.'), done: (c, d) => d.driven > 8 },
];

export class UI {
  constructor(game) {
    this.game = game;
    this.settings = game.settings;
    this.root = $('#ui');
    this.screens = {};
    this.stack = [];
    this.current = null;
    this.focusEl = null;
    this.toastsEl = null;
    this.tipIndex = 0;
    this.tipT = 0;
    this.tipDone = false;
    this._hud = {};
    this.units = 'metric';
    this.build();
  }

  // --------------------------------------------------------------- helpers
  fmtLen(m, d = 2) { return this.units === 'imperial' ? (m * 3.28084).toFixed(d - 1) + ' ft' : m.toFixed(d) + ' m'; }
  fmtVol(v, d = 1) { return this.units === 'imperial' ? (v * 1.30795).toFixed(d) + ' yd³' : v.toFixed(d) + ' m³'; }
  fmtSpeed(ms) { return this.units === 'imperial' ? (Math.abs(ms) * 2.23694).toFixed(1) + ' mph' : (Math.abs(ms) * 3.6).toFixed(1) + ' km/h'; }
  sound(kind) { this.game.audio && this.game.audio.ui(kind); }

  // ------------------------------------------------------------------ build
  build() {
    const r = this.root;
    this.buildLoading(r);
    this.buildMenu(r);
    this.buildMaps(r);
    this.buildMachine(r);
    this.buildSettings(r);
    this.buildControls(r);
    this.buildHelp(r);
    this.buildPause(r);
    this.buildAttach(r);
    this.buildHUD(r);
    this.toastsEl = h('div', { id: 'toasts' });
    r.append(this.toastsEl);
    this.buildTouch(r);
    r.addEventListener('click', (e) => { const b = e.target.closest('.nav'); if (b) this.sound('click'); this.game.audio && this.game.audio.init(); }, true);
    document.addEventListener('touchend', () => this.game.audio && this.game.audio.init(), { passive: true });
    document.addEventListener('keydown', () => this.game.audio && this.game.audio.init());
    document.addEventListener('pointerdown', () => this.game.audio && this.game.audio.init());
  }

  screen(id, cls = '') {
    const s = h('div', { id, class: 'screen hidden ' + cls });
    this.screens[id] = s;
    this.root.append(s);
    return s;
  }
  header(title, sub, back = true) {
    return h('div', { class: 'head' },
      back ? h('button', { class: 'nav back', onclick: () => this.back() }, '‹ Back') : null,
      h('div', { class: 'ht' }, h('div', { class: 'title' }, title), sub ? h('div', { class: 'sub' }, sub) : null));
  }

  buildLoading(r) {
    const s = this.screen('loading', 'center');
    s.append(h('div', { class: 'logo' }, h('span', {}, 'DIG'), h('b', {}, 'SITE')),
      h('div', { class: 'loadbar' }, h('i', { id: 'loadfill' })),
      h('div', { id: 'loadmsg', class: 'loadmsg' }, 'Loading…'),
      h('div', { id: 'loadtip', class: 'loadtip' }));
  }

  buildMenu(r) {
    const s = this.screen('menu', 'menu');
    s.append(
      h('div', { class: 'logo big' }, h('span', {}, 'DIG'), h('b', {}, 'SITE')),
      h('div', { class: 'tagline' }, 'EXCAVATOR OPERATOR SIMULATOR'),
      h('div', { class: 'hazard' }),
      h('div', { class: 'menubtns' },
        h('button', { class: 'nav primary', id: 'btn-start', onclick: () => this.game.startGame() }, '▶  START DIGGING'),
        h('button', { class: 'nav', onclick: () => this.show('maps') }, '🗺  Choose Map'),
        h('button', { class: 'nav', onclick: () => this.show('machine') }, '🚜  Choose Machine'),
        h('button', { class: 'nav', onclick: () => this.show('settings') }, '⚙  Settings'),
        h('button', { class: 'nav', onclick: () => this.show('controls') }, '🎮  Controls'),
        h('button', { class: 'nav', onclick: () => this.show('help') }, '❓  How to Play')),
      h('div', { class: 'menufoot', id: 'menufoot' }));
  }

  buildMaps(r) {
    const s = this.screen('maps', 'page');
    s.append(this.header('Choose a Site', 'Every map is randomly generated from a seed - same seed, same site.'));
    const grid = h('div', { class: 'cards' });
    this.mapCards = {};
    for (const m of MAPS) {
      const c = h('button', { class: 'nav card map', style: { '--accent': m.accent }, onclick: () => this.pickMap(m.id) },
        h('div', { class: 'ico' }, m.icon), h('div', { class: 'cn' }, m.name), h('div', { class: 'cd' }, m.blurb));
      this.mapCards[m.id] = c;
      grid.append(c);
    }
    const row = h('div', { class: 'row opts' },
      h('label', {}, 'Seed ', h('input', { id: 'seed', class: 'nav', type: 'text', inputmode: 'numeric', size: 10, onchange: (e) => this.setSeed(e.target.value) })),
      h('button', { class: 'nav', onclick: () => { this.setSeed(String((Math.random() * 1e6) | 0)); } }, '🎲 Random seed'),
      h('label', {}, 'Weather ', this.select('mapWeather', [['map', 'Map default'], ...WEATHER_LIST.map((w) => [w, w[0].toUpperCase() + w.slice(1)])], this.settings.get('gameplay.weather'), (v) => this.settings.set('gameplay.weather', v))),
      h('label', {}, 'Time ', this.select('mapTime', [['map', 'Map default'], ['6', 'Sunrise'], ['9', 'Morning'], ['12', 'Noon'], ['16', 'Afternoon'], ['19', 'Sunset'], ['22', 'Night'], ['2', 'Deep night']], String(this.settings.get('gameplay.timeMode') === 'map' ? 'map' : this.settings.get('gameplay.timeOfDay')), (v) => { if (v === 'map') this.settings.set('gameplay.timeMode', 'map'); else { this.settings.set('gameplay.timeMode', 'fixed'); this.settings.set('gameplay.timeOfDay', +v); } })));
    s.append(grid, row, h('div', { class: 'row end' }, h('button', { class: 'nav primary', onclick: () => this.game.startGame() }, '▶  Start here')));
    this.refreshMaps();
  }
  select(id, options, value, onChange) {
    const sel = h('select', { id, class: 'nav', onchange: (e) => onChange(e.target.value) });
    for (const [v, t] of options) sel.append(h('option', { value: v }, t));
    sel.value = value;
    return sel;
  }
  pickMap(id) { this.settings.set('map.id', id); this.refreshMaps(); this.sound('toggle'); }
  setSeed(v) { const n = parseInt(v, 10); this.settings.set('map.seed', Number.isFinite(n) ? Math.abs(n) % 1000000000 : 12345); this.refreshMaps(); }
  refreshMaps() {
    const cur = this.settings.get('map.id');
    for (const id in this.mapCards) this.mapCards[id].classList.toggle('sel', id === cur);
    const seed = $('#seed'); if (seed) seed.value = this.settings.get('map.seed');
  }

  buildMachine(r) {
    const s = this.screen('machine', 'page');
    s.append(this.header('Choose a Machine', 'Bigger machines reach further and carry more - but respond slower.'));
    const grid = h('div', { class: 'cards three' });
    this.machCards = {};
    for (const k of Object.keys(MACHINES)) {
      const m = MACHINES[k];
      const reach = (9.9 * m.scale).toFixed(1), depth = (6.7 * m.scale).toFixed(1);
      const c = h('button', { class: 'nav card mach', onclick: () => { this.settings.set('machine.cls', k); this.refreshMachine(); this.sound('toggle'); } },
        h('div', { class: 'ico' }, k === 'compact' ? '🚜' : k === 'standard' ? '🚧' : '🏗'),
        h('div', { class: 'cn' }, m.name), h('div', { class: 'cd' }, m.blurb),
        h('div', { class: 'spec' }, `Reach ${reach} m · Depth ${depth} m · Bucket ${(1.0 * m.scale ** 3).toFixed(2)} m³ · ${m.mass} t`));
      this.machCards[k] = c; grid.append(c);
    }
    const lv = h('div', { class: 'liveries' });
    this.liveryBtns = {};
    for (const l of LIVERIES) {
      const b = h('button', { class: 'nav chip', title: l.name, style: { background: '#' + l.color.toString(16).padStart(6, '0') }, onclick: () => { this.settings.set('machine.livery', l.id); this.refreshMachine(); this.game.recolor && this.game.recolor(); } });
      this.liveryBtns[l.id] = b; lv.append(b);
    }
    s.append(grid, h('div', { class: 'sub2' }, 'Paint'), lv, h('div', { class: 'row end' }, h('button', { class: 'nav primary', onclick: () => this.game.startGame() }, '▶  Start with this machine')));
    this.refreshMachine();
  }
  refreshMachine() {
    const cur = this.settings.get('machine.cls'), lv = this.settings.get('machine.livery');
    for (const k in this.machCards) this.machCards[k].classList.toggle('sel', k === cur);
    for (const k in this.liveryBtns) this.liveryBtns[k].classList.toggle('sel', k === lv);
  }

  // ---------------------------------------------------------------- settings
  buildSettings(r) {
    const s = this.screen('settings', 'page');
    s.append(this.header('Settings'));
    const tabs = h('div', { class: 'tabs' });
    const body = h('div', { class: 'setbody' });
    s.append(tabs, body);
    const S = this.settings;
    const G = this.game;
    const schema = {
      Graphics: [
        ['select', 'quality', 'Quality preset', [['low', 'Low (best for phones)'], ['medium', 'Medium'], ['high', 'High']], () => G.applyQuality(true)],
        ['range', 'resolution', 'Render resolution', 0.5, 1.5, 0.05, () => G.applyQuality(false)],
        ['toggle', 'autoRes', 'Dynamic resolution (keeps FPS up)', null, () => G.applyQuality(false)],
        ['range', 'fov', 'Cab field of view', 50, 100, 1, () => G.applyFov()],
        ['toggle', 'showFps', 'Show FPS counter', null, () => G.applyUiSettings()],
      ],
      Audio: [
        ['range', 'audio.master', 'Master volume', 0, 1, 0.05, () => G.audio.applyVolumes()],
        ['range', 'audio.engine', 'Engine', 0, 1.5, 0.05, () => G.audio.applyVolumes()],
        ['range', 'audio.effects', 'Effects', 0, 1.5, 0.05, () => G.audio.applyVolumes()],
        ['range', 'audio.ambient', 'Ambience', 0, 1.5, 0.05, () => G.audio.applyVolumes()],
      ],
      Controls: [
        ['select', 'controls.pattern', 'Lever pattern', [['iso', 'ISO (left: swing + arm, right: boom + bucket)'], ['sae', 'SAE / backhoe (left: swing + boom, right: arm + bucket)']], () => this.refreshControls()],
        ['range', 'controls.deadzone', 'Stick dead zone', 0, 0.35, 0.01],
        ['range', 'controls.sensitivity', 'Lever sensitivity', 0.5, 1.5, 0.05],
        ['range', 'controls.expo', 'Lever response curve', 1, 2.2, 0.05],
        ['toggle', 'controls.vibration', 'Controller vibration', null],
        ['range', 'controls.lookSpeed', 'Look speed', 0.3, 2.5, 0.05],
        ['toggle', 'controls.invertLook', 'Invert look', null],
        ['range', 'gameplay.headTrack', 'Cab view looks at tool height', 0, 1, 0.05],
        ['range', 'gameplay.shake', 'Engine vibration', 0, 1.5, 0.05],
      ],
      Gameplay: [
        ['select', 'gameplay.units', 'Units', [['metric', 'Metric (m, km/h)'], ['imperial', 'Imperial (ft, mph)']], () => G.applyUiSettings()],
        ['toggle', 'gameplay.hud', 'Show HUD', null, () => G.applyUiSettings()],
        ['toggle', 'gameplay.trucks', 'Dump trucks to load (earn money)', null, () => G.applyTrucks()],
        ['toggle', 'gameplay.autoLights', 'Auto lights at night', null],
        ['toggle', 'gameplay.tips', 'Show onboarding tips', null, () => { this.tipIndex = 0; }],
        ['select', 'gameplay.timeScale', 'Day/night cycle', [[0, 'Frozen time'], [0.01, 'Slow (≈ 25 min / day)'], [0.04, 'Fast (≈ 6 min / day)']], () => G.applyTimeScale()],
      ],
    };
    const get = (key) => S.get(key);
    const rowFor = (def) => {
      const [type, key, label] = def;
      const cb = def[def.length - 1];
      const after = typeof cb === 'function' ? cb : null;
      const row = h('div', { class: 'srow' }, h('div', { class: 'sl' }, label));
      if (type === 'range') {
        const [min, max, step] = [def[3], def[4], def[5]];
        const val = h('span', { class: 'sv' }, String(Math.round(get(key) * 100) / 100));
        const inp = h('input', { class: 'nav', type: 'range', min, max, step, value: get(key), oninput: (e) => { S.set(key, +e.target.value); val.textContent = String(Math.round(+e.target.value * 100) / 100); after && after(); } });
        row.append(inp, val);
      } else if (type === 'toggle') {
        const b = h('button', { class: 'nav toggle' + (get(key) ? ' on' : ''), onclick: () => { S.set(key, !get(key)); b.classList.toggle('on', !!get(key)); b.textContent = get(key) ? 'ON' : 'OFF'; after && after(); } }, get(key) ? 'ON' : 'OFF');
        row.append(b);
      } else if (type === 'select') {
        const sel = this.select('', def[3], String(get(key)), (v) => { const num = typeof get(key) === 'number' ? +v : v; S.set(key, num); after && after(); });
        row.append(sel);
      }
      return row;
    };
    this.tabButtons = {};
    const showTab = (name) => {
      body.innerHTML = '';
      for (const k in this.tabButtons) this.tabButtons[k].classList.toggle('sel', k === name);
      for (const def of schema[name]) body.append(rowFor(def));
      if (name === 'Gameplay') body.append(h('div', { class: 'srow' }, h('div', { class: 'sl' }, 'Progress'), h('button', { class: 'nav', onclick: () => { if (confirm('Reset all settings to defaults?')) { S.reset(); location.reload(); } } }, 'Reset all settings')));
      this.tabName = name;
    };
    for (const name of Object.keys(schema)) {
      const t = h('button', { class: 'nav tab', onclick: () => { showTab(name); this.sound('click'); } }, name);
      this.tabButtons[name] = t; tabs.append(t);
    }
    this.showTab = showTab;
    showTab('Graphics');
  }

  // ---------------------------------------------------------------- controls
  buildControls(r) {
    const s = this.screen('controls', 'page');
    s.append(this.header('Controls', 'Realistic excavator levers. Triggers and bumpers are the track pedals.'));
    const tabs = h('div', { class: 'tabs' });
    this.ctlBody = h('div', { class: 'ctlbody' });
    const names = [['pad', '🎮 Xbox controller'], ['kb', '⌨ Keyboard + mouse'], ['touch', '📱 Touch']];
    this.ctlTabs = {};
    for (const [id, label] of names) {
      const b = h('button', { class: 'nav tab', onclick: () => this.refreshControls(id) }, label);
      this.ctlTabs[id] = b; tabs.append(b);
    }
    s.append(tabs, this.ctlBody);
    this.ctlMode = isMobile ? 'touch' : 'pad';
    this.refreshControls();
  }
  patternLabels() {
    const sae = this.settings.get('controls.pattern') === 'sae';
    return sae
      ? { lsx: 'Swing left / right', lsy: 'Boom down / up', rsx: 'Bucket curl / dump', rsy: 'Arm out / in' }
      : { lsx: 'Swing left / right', lsy: 'Arm out / in', rsx: 'Bucket curl / dump', rsy: 'Boom down / up' };
  }
  refreshControls(mode) {
    if (mode) this.ctlMode = mode;
    for (const k in this.ctlTabs) this.ctlTabs[k].classList.toggle('sel', k === this.ctlMode);
    const b = this.ctlBody; b.innerHTML = '';
    const pl = this.patternLabels();
    const sae = this.settings.get('controls.pattern') === 'sae';
    if (this.ctlMode === 'pad') {
      b.append(h('div', { class: 'pad', html: padSVG(pl) }),
        h('div', { class: 'ctlnote' }, `Pattern: ${sae ? 'SAE / backhoe' : 'ISO'} (change under Settings → Controls). Push the stick forward = up on the table.`),
        table([
          ['Left stick', `${pl.lsy} (forward/back) · ${pl.lsx}`], ['Right stick', `${pl.rsy} (forward/back) · ${pl.rsx}`],
          ['LT / RT', 'Left / right track forward (analog pedals)'], ['LB / RB', 'Left / right track reverse (hold with LT/RT to feather)'],
          ['D-pad ▲ ▼', 'Dozer blade raise / lower'], ['D-pad ◀ ▶', 'Aux 1: tilt left/right · jaws · thumb'],
          ['X / B', 'Aux 2: rotate attachment ↺ / ↻'], ['A (hold)', 'Activate: breaker, auger, compactor, magnet'],
          ['Y tap / hold', 'Camera cycle / attachment menu'], ['L3 (click left stick)', 'Horn'],
          ['R3 (hold) + right stick', 'Look around'], ['Back tap / hold', 'Lights cycle / engine start-stop'], ['Start', 'Pause menu']]));
    } else if (this.ctlMode === 'kb') {
      b.append(table([
        ['W / S', pl.lsy.split(' / ')[0] + ' / ' + pl.lsy.split(' / ')[1] + ' (left lever)'], ['A / D', 'Swing left / right'],
        ['↑ ↓  (or I K)', pl.rsy + ' (right lever)'], ['← →  (or J L)', 'Bucket curl / dump'],
        ['Q / E', 'Left / right track forward'], ['Z / C', 'Left / right track reverse'], ['T / G', 'Both tracks forward / reverse'],
        ['Shift + WASD', 'Arcade driving'], ['R / F', 'Blade up / down'], ['N / M', 'Aux 1: tilt · jaws · thumb'], [', / .', 'Aux 2: rotate'],
        ['Space (hold)', 'Activate: hammer, auger, compactor, magnet'], ['H', 'Horn'], ['B', 'Lights'], ['Enter', 'Engine start / stop'],
        ['Y / U', 'Wipers / beacon'], ['V', 'Cycle camera'], ['Mouse drag', 'Look around (cab) / orbit'], ['Mouse wheel', 'Zoom'],
        ['Tab / 1-9', 'Attachment menu / quick select'], ['X', 'Minimap: terrain ↔ cut/fill'], ['` (backtick)', 'Set grade benchmark at the bucket'],
        ['O', 'Toggle HUD'], ['\\', 'Travel speed hi/lo'], ['F2', 'Photo mode (hide HUD)'], ['F8', 'Save screenshot (PNG)'], ['F9', 'Performance overlay'], ['Esc / P', 'Pause']]));
    } else {
      b.append(table([
        ['Left / right pad', 'The two levers (drag in any direction). Same pattern as above.'], ['DIG / DRIVE button', 'Switch the pads between levers and track pedals'],
        ['Drag empty screen', 'Look around'], ['Pinch / buttons', 'Zoom, camera, lights, horn'], ['▲▼ blade, ◀▶ ↺↻ aux, ⚡ activate', 'Context buttons appear for the current attachment'],
        ['☰', 'Pause menu with the attachment list']]));
    }
  }

  buildHelp(r) {
    const s = this.screen('help', 'page');
    s.append(this.header('How to Play'), h('div', { class: 'helpbody', html: `
      <h3>Dig</h3><p>Lower the bucket onto the ground, then <b>pull the arm in and curl the bucket</b> at the same time. The bucket fills as it moves through soil - harder ground (clay, frozen soil) digs slower. Rock and pavement cannot be dug: use the <b>Rock Breaker</b> or <b>Ripper</b>.</p>
      <h3>Dump</h3><p>Raise the boom, swing over the heap or the dump truck and <b>uncurl</b> the bucket. Loose soil is bulkier than undug soil (swell), so a refilled hole leaves a mound.</p>
      <h3>Trucks</h3><p>Dump trucks arrive at the yellow bay on the map, wait for you to fill them, then drive off. You get paid per m³ - sand and gravel pay best.</p>
      <h3>Surface</h3><p>Soil slumps at its natural angle of repose, tracks leave ruts, pits below the water table flood, stones appear when you dig through gravel.</p>
      <h3>Machine control</h3><p>The HUD shows the bucket depth below the original ground. Press <b>\` / the Benchmark button</b> to set a target level and the HUD guides you to grade. The minimap's <b>cut/fill</b> view shows where you have removed (blue) or added (orange) material.</p>
      <h3>Attachments</h3><p>Open the attachment menu to swap tools - bucket variants, thumb, tiltrotator, breaker, grapple, auger, ripper, compactor, forks and magnet.</p>
      <h3>Hazards</h3><p>Buried utility lines on the city site, deep water, steep slopes and heavy loads at full reach. Take your time!</p>` }));
  }

  // ------------------------------------------------------------------ pause
  buildPause(r) {
    const s = this.screen('pause', 'center pausemenu');
    s.append(h('div', { class: 'title big' }, 'PAUSED'), h('div', { class: 'menubtns' },
      h('button', { class: 'nav primary', id: 'btn-resume', onclick: () => this.game.resume() }, '▶  Resume'),
      h('button', { class: 'nav', onclick: () => this.game.openAttach() }, '🔧  Attachments'),
      h('button', { class: 'nav', onclick: () => this.game.refuel() }, '⛽  Refuel'),
      h('button', { class: 'nav', onclick: () => { this.game.resume(); this.game.togglePhoto(true); } }, '📷  Photo mode (hide HUD)'),
      h('button', { class: 'nav', onclick: () => { this.game.resume(); this.game.resetMachine(); } }, '📍  Reset machine position'),
      h('button', { class: 'nav', onclick: () => this.show('settings') }, '⚙  Settings'),
      h('button', { class: 'nav', onclick: () => this.show('controls') }, '🎮  Controls'),
      h('button', { class: 'nav', onclick: () => this.game.restartWorld() }, '🔄  New site (reroll seed)'),
      h('button', { class: 'nav', onclick: () => this.game.toMenu() }, '🏠  Main menu')));
  }

  buildAttach(r) {
    const s = this.screen('attach', 'page attachpage');
    s.append(this.header('Quick coupler', 'Pick a coupler, a tool and a size - they stack, so pallet forks on a tiltrotator work.'));
    this.adCards = {}; this.szChips = {}; this.attCards = {};
    const adRow = h('div', { class: 'chiprow' });
    for (const a of ADAPTERS) { const c = h('button', { class: 'nav chipbtn', title: a.desc, onclick: () => this.game.changeLoadout({ adapter: a.id }, { resume: false }) }, a.name); this.adCards[a.id] = c; adRow.append(c); }
    const szRow = h('div', { class: 'chiprow' });
    TOOL_SIZES.forEach((z, i) => { const c = h('button', { class: 'nav chipbtn small', onclick: () => this.game.changeLoadout({ size: i }, { resume: false }) }, z.label); this.szChips[i] = c; szRow.append(c); });
    this.loadoutInfo = h('div', { class: 'sub2 loadoutinfo' });
    const grid = h('div', { class: 'cards attgrid' });
    ATTACHMENTS.forEach((a, i) => {
      const c = h('button', { class: 'nav card att', onclick: () => this.game.changeLoadout({ tool: a.id }, { resume: false }) },
        h('div', { class: 'key' }, i < 10 ? String((i + 1) % 10 || 10) : ''), h('div', { class: 'ico' }, a.icon), h('div', { class: 'cn' }, a.name), h('div', { class: 'cd' }, a.desc));
      this.attCards[a.id] = c; grid.append(c);
    });
    s.append(h('div', { class: 'sub2' }, 'Coupler  ([ ] to cycle)'), adRow, h('div', { class: 'sub2' }, 'Tool size  (- / + to change)'), szRow, this.loadoutInfo, h('div', { class: 'sub2' }, 'Tool'), grid,
      h('div', { class: 'row' }, h('button', { class: 'nav primary', onclick: () => this.game.resume() }, '▶  Back to work'), h('button', { class: 'nav', onclick: () => this.game.setBenchmark() }, '📏 Set grade benchmark here'), h('button', { class: 'nav', onclick: () => this.game.clearBenchmark() }, 'Clear benchmark')));
  }
  refreshLoadout(l) {
    if (!l || !this.attCards) return;
    for (const id in this.attCards) this.attCards[id].classList.toggle('sel', id === l.tool);
    for (const id in this.adCards) this.adCards[id].classList.toggle('sel', id === l.adapter);
    for (const i in this.szChips) this.szChips[i].classList.toggle('sel', +i === l.size);
    const w = this.game.world, att = w && w.machine.attachment;
    if (this.loadoutInfo && att) this.loadoutInfo.textContent = att.name;
  }

  // -------------------------------------------------------------------- HUD
  buildHUD(r) {
    const hud = (this.hud = h('div', { id: 'hud', class: 'hidden' }));
    this._hud.attIcon = h('span', { class: 'aicon' }); this._hud.attName = h('span', { class: 'aname' });
    this._hud.fillBar = h('div', { class: 'bar fill' }, h('i'), h('span'));
    this._hud.hint = h('div', { class: 'hint' });
    const tl = h('div', { id: 'hud-tl', class: 'panel' }, h('div', { class: 'attrow' }, this._hud.attIcon, this._hud.attName), this._hud.fillBar, this._hud.hint);
    this._hud.stats = h('div', { class: 'stats' });
    this._hud.truck = h('div', { class: 'bar truck hidden' }, h('i'), h('span'));
    this.mini = h('canvas', { id: 'mini', width: 168, height: 168 });
    this._hud.miniLabel = h('div', { class: 'minilabel' });
    const mapWrap = h('div', { class: 'minimap' }, this.mini, this._hud.miniLabel,
      h('div', { class: 'minibtns' }, h('button', { class: 'nav mini-b', onclick: () => this.game.miniToggle() }, '◐'), h('button', { class: 'nav mini-b', onclick: () => this.game.miniZoom() }, '⊕')));
    const tr = h('div', { id: 'hud-tr' }, h('div', { class: 'panel' }, this._hud.stats, this._hud.truck), mapWrap);
    // bottom gauges
    const g = (this._hud.g = {});
    g.rpm = h('div', { class: 'bar rpm' }, h('i'), h('span'));
    g.fuel = h('div', { class: 'bar fuelb' }, h('i'), h('span'));
    g.speed = h('div', { class: 'gv' }, h('small', {}, 'SPEED'), h('b', {}, '0'));
    g.depth = h('div', { class: 'gv wide' }, h('small', {}, 'DEPTH'), h('b', {}, '0.00'));
    g.grade = h('div', { class: 'grade hidden' }, h('div', { class: 'gtrack' }, h('div', { class: 'gtarget' }), h('div', { class: 'gmark' })), h('div', { class: 'gtxt' }));
    g.heading = h('div', { class: 'gv' }, h('small', {}, 'HDG'), h('b', {}, 'N'));
    g.tilt = h('div', { class: 'tilt' }, h('div', { class: 'horizon' }), h('div', { class: 'tmark' }));
    g.load = h('div', { class: 'bar load' }, h('i'), h('span'));
    const bottom = h('div', { id: 'hud-bottom', class: 'panel' }, g.rpm, g.load, g.fuel, g.speed, g.heading, g.tilt, g.depth, g.grade);
    this._hud.warn = h('div', { id: 'hud-warn' });
    this._hud.tip = h('div', { id: 'hud-tip', class: 'hidden' });
    this._hud.fps = h('div', { id: 'hud-fps', class: 'hidden' });
    this._hud.cam = h('div', { id: 'hud-cam' });
    hud.append(tl, tr, bottom, this._hud.warn, this._hud.tip, this._hud.fps, this._hud.cam);
    r.append(hud);
    this.photoBtn = h('div', { id: 'photo-bar', class: 'hidden' },
      h('button', { onclick: () => this.game.screenshot(), title: 'Save screenshot (F8)' }, '📷'),
      h('button', { onclick: () => this.game.togglePhoto(false), title: 'Exit photo mode (F2)' }, '✕'));
    r.append(this.photoBtn);
  }

  setPhoto(on) { this.photoBtn.classList.toggle('hidden', !on); }

  setHint(device, att) {
    const dev = device;
    const a = att || {};
    const parts = [];
    const hn = a.hints || {};
    if (dev === 'gamepad') {
      if (hn.activate) parts.push(`<kbd>A</kbd> ${hn.activate}`);
      if (hn.aux1) parts.push(`<kbd>◀ ▶</kbd> ${hn.aux1[0]} / ${hn.aux1[1]}`);
      if (hn.aux2) parts.push(`<kbd>X</kbd><kbd>B</kbd> ${hn.aux2[0]} / ${hn.aux2[1]}`);
      parts.push('<kbd>▲▼</kbd> Blade');
    } else if (dev === 'touch') {
      if (hn.activate) parts.push(`⚡ ${hn.activate}`);
    } else {
      if (hn.activate) parts.push(`<kbd>Space</kbd> ${hn.activate}`);
      if (hn.aux1) parts.push(`<kbd>N</kbd><kbd>M</kbd> ${hn.aux1[0]} / ${hn.aux1[1]}`);
      if (hn.aux2) parts.push(`<kbd>,</kbd><kbd>.</kbd> ${hn.aux2[0]} / ${hn.aux2[1]}`);
      parts.push('<kbd>R</kbd><kbd>F</kbd> Blade');
    }
    const html = parts.join(' &nbsp;·&nbsp; ');
    if (this._hud.hint.innerHTML !== html) this._hud.hint.innerHTML = html;
  }

  /** Per-frame HUD refresh. d = data bundle from the game. */
  updateHUD(dt, d) {
    const H = this._hud, g = H.g;
    if (d.hudVisible !== this._hudVis) { this._hudVis = d.hudVisible; this.hud.classList.toggle('hidden', !d.hudVisible); }
    if (!d.hudVisible) return;
    const set = (el, txt) => { if (el.textContent !== txt) el.textContent = txt; };
    H.attIcon.textContent = d.attIcon; set(H.attName, d.attName);
    const fb = H.fillBar;
    if (d.fillCap > 0) { fb.classList.remove('hidden'); fb.firstChild.style.width = clamp(d.fillFrac * 100, 0, 100) + '%'; set(fb.lastChild, `${this.fmtVol(d.fill, 2)} / ${this.fmtVol(d.fillCap, 2)}`); fb.classList.toggle('over', d.fillFrac > 1); }
    else fb.classList.add('hidden');
    set(H.stats, `Excavated ${this.fmtVol(d.dug)}  ·  Earned $${Math.round(d.earned)}`);
    const tb = H.truck;
    if (d.truck) { tb.classList.remove('hidden'); tb.firstChild.style.width = clamp(d.truck.fill * 100, 0, 100) + '%'; set(tb.lastChild, `TRUCK ${Math.round(d.truck.fill * 100)}%  ${d.truck.state === 'arriving' ? '(arriving)' : d.truck.state === 'leaving' ? '(leaving)' : ''}`); tb.classList.toggle('full', d.truck.fill >= 1); }
    else tb.classList.add('hidden');
    g.rpm.firstChild.style.width = clamp((d.rpm - 600) / 1700, 0, 1) * 100 + '%'; set(g.rpm.lastChild, `${Math.round(d.rpm)} rpm`);
    g.load.firstChild.style.width = clamp(d.load, 0, 1) * 100 + '%'; set(g.load.lastChild, 'HYD ' + Math.round(d.load * 100) + '%');
    g.fuel.firstChild.style.width = clamp(d.fuel, 0, 1) * 100 + '%'; set(g.fuel.lastChild, 'FUEL ' + Math.round(d.fuel * 100) + '%'); g.fuel.classList.toggle('low', d.fuel < 0.15);
    set(g.speed.lastChild, this.fmtSpeed(d.speed));
    set(g.heading.lastChild, d.heading);
    g.tilt.firstChild.style.transform = `translateY(${clamp(-d.pitch * 90, -18, 18)}px) rotate(${(-d.roll * 57.3).toFixed(1)}deg)`;
    g.tilt.classList.toggle('warn', Math.max(Math.abs(d.pitch), Math.abs(d.roll)) > 0.4);
    set(g.depth.lastChild, (d.toolDepth >= 0 ? '+' : '−') + this.fmtLen(Math.abs(d.toolDepth)));
    const gr = g.grade;
    if (d.benchmark != null) {
      gr.classList.remove('hidden');
      const diff = d.toolAbs - d.benchmark;     // + above target
      const pos = clamp(0.5 - diff / 1.0, 0, 1);
      gr.querySelector('.gmark').style.top = pos * 100 + '%';
      const txt = Math.abs(diff) < 0.05 ? 'ON GRADE' : diff > 0 ? `CUT ${this.fmtLen(diff)}` : `FILL ${this.fmtLen(-diff)}`;
      set(gr.querySelector('.gtxt'), txt);
      gr.classList.toggle('ok', Math.abs(diff) < 0.05);
    } else gr.classList.add('hidden');
    set(H.warn, d.warn || '');
    H.warn.classList.toggle('show', !!d.warn);
    set(H.cam, CAM_MODES[d.cam] + ' view');
    if (d.fps != null) { H.fps.classList.remove('hidden'); set(H.fps, `${Math.round(d.fps)} fps · ${d.res}x · ${d.tris} tris`); } else H.fps.classList.add('hidden');
    // tips
    this._tips(dt, d);
  }
  _tips(dt, d) {
    const el = this._hud.tip;
    if (!this.settings.get('gameplay.tips') || this.tipIndex >= TIPS.length) { el.classList.add('hidden'); return; }
    const tip = TIPS[this.tipIndex];
    this.tipT += dt;
    el.classList.remove('hidden');
    const dev = this.game.input.lastDevice, sae = this.settings.get('controls.pattern') === 'sae';
    const key = tip.id + '|' + dev + '|' + sae;
    if (el.dataset.key !== key) {
      if (el.dataset.id !== tip.id) { this.tipT = 0; this.tipDone = false; }
      el.dataset.id = tip.id; el.dataset.key = key; el.textContent = tip.text(dev, sae);
    }
    const ok = tip.auto ? this.tipT > tip.auto : tip.done(null, d);
    if (ok) { this.tipDone = true; el.classList.add('okay'); }
    if (this.tipDone && this.tipT > 1.6 + (tip.auto ? 0 : 0.2)) { el.classList.remove('okay'); this.tipIndex++; this.tipT = 0; el.dataset.id = ''; el.dataset.key = ''; }
    if (this.tipT > 50 && !this.tipDone) this.tipIndex++;
  }

  clearToasts() { this.toastsEl.replaceChildren(); }

  toast(text, kind = 'info') {
    const t = h('div', { class: 'toast ' + kind }, text);
    this.toastsEl.append(t);
    setTimeout(() => t.classList.add('out'), 3200);
    setTimeout(() => t.remove(), 3800);
    while (this.toastsEl.children.length > 4) this.toastsEl.firstChild.remove();
  }

  // ---------------------------------------------------------------- loading
  setLoading(p, msg, tip) {
    $('#loadfill').style.width = Math.round(p * 100) + '%';
    if (msg) $('#loadmsg').textContent = msg;
    if (tip) $('#loadtip').textContent = tip;
  }

  // --------------------------------------------------------------- navigation
  show(id, push = true) {
    if (this.current && push) this.stack.push(this.current);
    for (const k in this.screens) this.screens[k].classList.add('hidden');
    this.current = id;
    if (id) { this.screens[id].classList.remove('hidden'); this.screens[id].scrollTop = 0; }
    this.root.classList.toggle('overlay-open', !!id);
    this.focusFirst();
    if (id === 'settings') this.showTab(this.tabName || 'Graphics');
    if (id === 'controls') this.refreshControls();
    if (id === 'attach') this.refreshLoadout(this.settings.get('loadout'));
    if (id === 'menu') {
      const st = this.settings.get('stats') || {};
      const life = st.dug > 0.5 ? '  ·  Lifetime: ' + this.fmtVol(st.dug) + ' moved, $' + Math.round(st.earned || 0) + ' earned' : '';
      $('#menufoot').textContent = (this.game.worldSummary ? this.game.worldSummary() : '') + life;
    }
    this.game.onScreen && this.game.onScreen(id);
  }
  hide() { this.stack.length = 0; this.show(null, false); }
  back() {
    const prev = this.stack.pop();
    if (prev === undefined) { this.game.onBackAtRoot && this.game.onBackAtRoot(); return; }
    this.sound('close');
    this.show(prev, false);
  }
  navEls() {
    const s = this.current ? this.screens[this.current] : null;
    if (!s) return [];
    return [...s.querySelectorAll('.nav')].filter((e) => !e.disabled && e.offsetParent !== null);
  }
  focusFirst() {
    const els = this.navEls();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur && document.activeElement.blur();
    const pref = els.find((e) => e.classList.contains('primary') || e.classList.contains('sel')) || els[0];
    this.setFocus(pref);
  }
  setFocus(el) {
    if (this.focusEl) this.focusEl.classList.remove('focus');
    this.focusEl = el || null;
    if (el) { el.classList.add('focus'); try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ } }
  }
  /** Process gamepad / keyboard navigation events. */
  handleNav(events) {
    for (const ev of events) {
      const els = this.navEls();
      if (!els.length) continue;
      if (!this.focusEl || !els.includes(this.focusEl)) { this.setFocus(els[0]); continue; }
      const f = this.focusEl;
      if (ev === 'accept') { if (f.tagName === 'INPUT' && f.type === 'text') f.focus(); else f.click(); }
      else if (ev === 'back') this.back();
      else if (ev === 'tabL' || ev === 'tabR') {
        const tabs = els.filter((e) => e.classList.contains('tab'));
        if (tabs.length) { const i = tabs.findIndex((t) => t.classList.contains('sel')); tabs[(i + (ev === 'tabR' ? 1 : -1) + tabs.length) % tabs.length].click(); }
      } else if ((ev === 'left' || ev === 'right') && f.tagName === 'INPUT' && f.type === 'range') {
        const st = +f.step || 1; f.value = clamp(+f.value + (ev === 'right' ? st : -st), +f.min, +f.max); f.dispatchEvent(new Event('input'));
      } else if ((ev === 'left' || ev === 'right') && f.tagName === 'SELECT') {
        const i = f.selectedIndex + (ev === 'right' ? 1 : -1); if (i >= 0 && i < f.options.length) { f.selectedIndex = i; f.dispatchEvent(new Event('change')); }
      } else this.moveFocus(ev, els);
    }
  }
  moveFocus(dir, els) {
    const f = this.focusEl.getBoundingClientRect();
    const cx = f.left + f.width / 2, cy = f.top + f.height / 2;
    let best = null, bs = 1e18;
    for (const e of els) {
      if (e === this.focusEl) continue;
      const r = e.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const dx = x - cx, dy = y - cy;
      let primary, secondary;
      if (dir === 'up') { if (dy >= -4) continue; primary = -dy; secondary = Math.abs(dx); }
      else if (dir === 'down') { if (dy <= 4) continue; primary = dy; secondary = Math.abs(dx); }
      else if (dir === 'left') { if (dx >= -4) continue; primary = -dx; secondary = Math.abs(dy); }
      else { if (dx <= 4) continue; primary = dx; secondary = Math.abs(dy); }
      const score = primary + secondary * 2.2;
      if (score < bs) { bs = score; best = e; }
    }
    if (best) { this.setFocus(best); this.sound('click'); }
  }

  // ------------------------------------------------------------------- touch
  buildTouch(r) {
    const t = (this.touchEl = h('div', { id: 'touch', class: 'hidden' }));
    const state = this.game.input.touch;
    const mkStick = (side) => {
      const base = h('div', { class: 'stick ' + side }, h('div', { class: 'knob' }), h('div', { class: 'slabel' }));
      let pid = null;
      const knob = base.firstChild;
      const setVal = (x, y) => {
        if (side === 'l') { state.lx = x; state.ly = y; } else { state.rx = x; state.ry = y; }
        const rc = base.getBoundingClientRect(), kr = knob.offsetWidth / 2, kh = knob.offsetHeight / 2;
        knob.style.transform = `translate(${x * Math.max(0, rc.width / 2 - kr - 2)}px, ${-y * Math.max(0, rc.height / 2 - kh - 2)}px)`;
      };
      base._reset = () => setVal(0, 0);
      const move = (e) => {
        if (e.pointerId !== pid) return;
        const rc = base.getBoundingClientRect();
        // the knob follows the finger until it reaches the rim, so measure against the knob's travel
        const rx = Math.max(10, rc.width / 2 - knob.offsetWidth / 2), ry = Math.max(10, rc.height / 2 - knob.offsetHeight / 2);
        let x = (e.clientX - (rc.left + rc.width / 2)) / rx, y = -(e.clientY - (rc.top + rc.height / 2)) / ry;
        if (state.mode === 'drive') { x = 0; y = clamp(y, -1, 1); }
        else { const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } }
        setVal(Math.abs(x) < 0.08 ? 0 : x, Math.abs(y) < 0.08 ? 0 : y);
      };
      base.addEventListener('pointerdown', (e) => { pid = e.pointerId; try { base.setPointerCapture(pid); } catch (err) { /* synthetic or already-released pointer */ } e.stopPropagation(); move(e); this.game.input.lastDevice = 'touch'; state.active = true; });
      base.addEventListener('pointermove', (e) => { move(e); e.stopPropagation(); });
      const up = (e) => { if (e.pointerId === pid) { pid = null; setVal(0, 0); } };
      base.addEventListener('pointerup', up); base.addEventListener('pointercancel', up);
      return base;
    };
    this.stickL = mkStick('l'); this.stickR = mkStick('r');
    const btn = (label, cls, down, up) => {
      const b = h('button', { class: 'tb ' + cls }, label);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); try { b.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } b.classList.add('down'); this.game.input.lastDevice = 'touch'; state.active = true; down(); });
      const u = (e) => { b.classList.remove('down'); up && up(); };
      b.addEventListener('pointerup', u); b.addEventListener('pointercancel', u);
      return b;
    };
    const tap = (label, cls, fn) => btn(label, cls, fn, null);
    const hold = (label, cls, prop, val) => btn(label, cls, () => { state[prop] = val; }, () => { state[prop] = 0; });
    this.touchBtns = {};
    this.modeBtn = tap('DIG', 'mode', () => { state.mode = state.mode === 'dig' ? 'drive' : 'dig'; this.modeBtn.textContent = state.mode === 'dig' ? 'DIG' : 'DRIVE'; this.touchEl.classList.toggle('drive', state.mode === 'drive'); this.sound('toggle'); });
    const top = h('div', { class: 'ttop' },
      tap('☰', 'sm', () => this.game.pause()), tap('🎥', 'sm', () => this.game.input.just.add('camera')), tap('🔧', 'sm', () => this.game.openAttach()),
      tap('💡', 'sm', () => this.game.input.just.add('lights')), tap('📣', 'sm hornb', () => {}), tap('⏻', 'sm', () => this.game.input.just.add('engine')), tap('🗺', 'sm', () => this.game.miniToggle()));
    // horn is a hold button
    const horn = top.children[4];
    horn.addEventListener('pointerdown', () => { state.horn = 1; }); horn.addEventListener('pointerup', () => { state.horn = 0; }); horn.addEventListener('pointercancel', () => { state.horn = 0; });
    const act = hold('⚡', 'act', 'activate', 1);
    const bladeUp = hold('▲', 'sm blade', 'blade', 1), bladeDn = hold('▼', 'sm blade', 'blade', -1);
    const a1l = hold('◀', 'sm aux', 'aux1', -1), a1r = hold('▶', 'sm aux', 'aux1', 1), a2l = hold('↺', 'sm aux', 'aux2', -1), a2r = hold('↻', 'sm aux', 'aux2', 1);
    this.touchAct = act; this.touchAux = [a1l, a1r, a2l, a2r];
    t.append(this.stickL, this.stickR, this.modeBtn, top, h('div', { class: 'tblade' }, bladeUp, bladeDn), h('div', { class: 'taux' }, a1l, a1r, a2l, a2r), act);
    r.append(t);
    // zoom pinch on the canvas handled in game via wheel emulation
  }
  setTouchVisible(on, att) {
    this.touchEl.classList.toggle('hidden', !on);
    if (!on) return;
    const hn = (att && att.hints) || {};
    this.touchAct.style.display = hn.activate ? '' : 'none';
    this.touchAux[0].style.display = this.touchAux[1].style.display = hn.aux1 ? '' : 'none';
    this.touchAux[2].style.display = this.touchAux[3].style.display = hn.aux2 ? '' : 'none';
    this.stickL.querySelector('.slabel').textContent = this.touchEl.classList.contains('drive') ? 'LEFT TRACK' : this.patternLabels().lsy.split(' / ')[0].replace(/ left.*/, '') + ' / swing';
    this.stickR.querySelector('.slabel').textContent = this.touchEl.classList.contains('drive') ? 'RIGHT TRACK' : this.patternLabels().rsy.split(' / ')[0] + ' / bucket';
  }
}

function table(rows) {
  const t = h('div', { class: 'ctltable' });
  for (const [k, v] of rows) t.append(h('div', { class: 'ck' }, k), h('div', { class: 'cv' }, v));
  return t;
}

/** Simplified controller diagram with callouts. */
function padSVG(pl) {
  const L = (x, y, anchor, t, sub) => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="lt">${t}</text>${sub ? `<text x="${x}" y="${y + 16}" text-anchor="${anchor}" class="ls">${sub}</text>` : ''}`;
  return `<svg viewBox="0 0 760 360" xmlns="http://www.w3.org/2000/svg">
  <style>.lt{font:700 15px system-ui;fill:#f2b705}.ls{font:13px system-ui;fill:#cdd3d9}.ln{stroke:#6a727a;stroke-width:1.5;fill:none}</style>
  <path d="M250 110c-50 0-90 30-110 100-18 60-10 110 30 112 30 2 44-30 70-52h200c26 22 40 54 70 52 40-2 48-52 30-112-20-70-60-100-110-100z" fill="#2a2f35" stroke="#59626b" stroke-width="3"/>
  <rect x="200" y="82" width="86" height="26" rx="12" fill="#3b424a" stroke="#59626b"/><rect x="474" y="82" width="86" height="26" rx="12" fill="#3b424a" stroke="#59626b"/>
  <rect x="205" y="58" width="78" height="22" rx="10" fill="#444c55" stroke="#59626b"/><rect x="477" y="58" width="78" height="22" rx="10" fill="#444c55" stroke="#59626b"/>
  <circle cx="238" cy="176" r="30" fill="#1a1d21" stroke="#79838d" stroke-width="3"/><circle cx="238" cy="176" r="16" fill="#3a4047"/>
  <circle cx="470" cy="236" r="30" fill="#1a1d21" stroke="#79838d" stroke-width="3"/><circle cx="470" cy="236" r="16" fill="#3a4047"/>
  <path d="M330 220h20v-20h20v20h20v20h-20v20h-20v-20h-20z" fill="#1a1d21" stroke="#79838d" stroke-width="2"/>
  <circle cx="530" cy="176" r="12" fill="#c9302c"/><text x="530" y="181" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">B</text>
  <circle cx="500" cy="152" r="12" fill="#d8b200"/><text x="500" y="157" text-anchor="middle" fill="#222" font-size="13" font-weight="700">Y</text>
  <circle cx="500" cy="200" r="12" fill="#2f9e44"/><text x="500" y="205" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">A</text>
  <circle cx="470" cy="176" r="12" fill="#2b6cb0"/><text x="470" y="181" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">X</text>
  <circle cx="318" cy="168" r="6" fill="#59626b"/><circle cx="442" cy="168" r="6" fill="#59626b"/>
  <path class="ln" d="M205 70H110"/>${L(106, 66, 'end', 'LT', 'Left track forward')}
  <path class="ln" d="M283 94H110"/>${L(106, 106, 'end', 'LB', 'Left track reverse')}
  <path class="ln" d="M555 70H650"/>${L(654, 66, 'start', 'RT', 'Right track forward')}
  <path class="ln" d="M560 94H650"/>${L(654, 106, 'start', 'RB', 'Right track reverse')}
  <path class="ln" d="M208 176H110"/>${L(106, 160, 'end', 'Left stick', pl.lsy + ' · ' + pl.lsx)}
  <path class="ln" d="M498 236H650"/>${L(654, 232, 'start', 'Right stick', pl.rsy + ' · ' + pl.rsx)}
  <path class="ln" d="M330 240H200V310H110"/>${L(106, 318, 'end', 'D-pad', '▲▼ blade · ◀▶ aux1 (tilt/jaws)')}
  <path class="ln" d="M530 164H650V140"/>${L(654, 136, 'start', 'X / B / A / Y', 'X,B rotate · A activate · Y camera')}
  <path class="ln" d="M380 300V345"/>${L(380, 345, 'middle', 'L3 horn · R3 hold = look', 'Back = lights · Start = pause')}
  </svg>`;
}
