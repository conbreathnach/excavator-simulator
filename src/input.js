// Unified input: Xbox/standard gamepad, keyboard + mouse, and on-screen touch controls -> one `controls` object.
import { clamp } from './util.js';

const DEAD = 0.12;

function radial(x, y, dz) {
  const m = Math.hypot(x, y);
  if (m < dz) return [0, 0];
  const k = Math.min(1, (m - dz) / (1 - dz)) / m;
  return [x * k, y * k];
}
const curve = (v, expo) => Math.sign(v) * Math.pow(Math.abs(v), expo);

export class Input {
  constructor(settings, canvas) {
    this.settings = settings;
    this.canvas = canvas;
    this.keys = new Set();
    this.just = new Set();
    this.navQueue = [];
    this.gameActive = false;
    this.lastDevice = 'keyboard';
    this.gamepadConnected = false;
    this.gpName = '';
    this.padIndex = -1;
    this.touch = { lx: 0, ly: 0, rx: 0, ry: 0, tl: 0, tr: 0, mode: 'dig', activate: 0, aux1: 0, aux2: 0, blade: 0, horn: 0, active: false };
    this.look = { dx: 0, dy: 0, stickX: 0, stickY: 0, held: false, wheel: 0 };
    this.controls = {
      boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0,
      raw: { lx: 0, ly: 0, rx: 0, ry: 0 },
    };
    this._prevBtn = [];
    this._hold = {};
    this._navHold = { dir: null, t: 0, rep: 0 };
    this._drag = null;
    this._pinch = null;
    this.rumbleT = 0;
    this.mouseDown = false;
    this._bind();
  }

  _bind() {
    window.addEventListener('keydown', (e) => this._key(e, true));
    window.addEventListener('keyup', (e) => this._key(e, false));
    window.addEventListener('blur', () => { this.keys.clear(); });
    window.addEventListener('gamepadconnected', (e) => { this.gamepadConnected = true; this.gpName = e.gamepad.id; this.padIndex = e.gamepad.index; this.lastDevice = 'gamepad'; });
    window.addEventListener('gamepaddisconnected', (e) => { if (e.gamepad.index === this.padIndex) { this.gamepadConnected = false; this.padIndex = -1; } });
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this._pdown(e));
    window.addEventListener('pointermove', (e) => this._pmove(e));
    window.addEventListener('pointerup', (e) => this._pup(e));
    window.addEventListener('pointercancel', (e) => this._pup(e));
    c.addEventListener('wheel', (e) => { this.look.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ------------------------------------------------------------------ keyboard
  _key(e, down) {
    if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const code = e.code;
    if (down) {
      this.lastDevice = 'keyboard';
      if (!this.keys.has(code)) this._keyEdge(code, e);
      this.keys.add(code);
    } else this.keys.delete(code);
    if (this.gameActive && (code.startsWith('Arrow') || code === 'Space' || code === 'Tab' || code.startsWith('Digit') || code === 'Backquote')) e.preventDefault();
    if (down && !this.gameActive) this._navKey(code);
  }
  _keyEdge(code, e) {
    const j = this.just;
    switch (code) {
      case 'KeyV': j.add('camera'); break;
      case 'KeyB': j.add('lights'); break;
      case 'Enter': if (this.gameActive) j.add('engine'); break;
      case 'KeyY': j.add('wipers'); break;
      case 'KeyU': j.add('beacon'); break;
      case 'KeyO': j.add('hud'); break;
      case 'KeyX': j.add('map'); break;
      case 'Tab': j.add('attachMenu'); break;
      case 'Escape': case 'KeyP': j.add('pause'); break;
      case 'KeyH': j.add('horn_press'); break;
      case 'KeyI': break;
      case 'KeyN': break;
      case 'Backslash': j.add('travelSpeed'); break;
      case 'KeyG': break;
      case 'KeyF': break;
      case 'Home': j.add('resetView'); break;
      case 'BracketLeft': if (this.gameActive) j.add('adapterPrev'); break;
      case 'BracketRight': if (this.gameActive) j.add('adapterNext'); break;
      case 'Minus': if (this.gameActive) j.add('sizeDown'); break;
      case 'Equal': if (this.gameActive) j.add('sizeUp'); break;
      case 'F2': j.add('photo'); break;
      case 'F8': j.add('shot'); break;
      case 'F9': j.add('perf'); break;
      default:
        if (/^Digit[1-9]$/.test(code)) j.add('attach' + code.slice(5));
        else if (code === 'Digit0') j.add('attach10');
    }
  }
  _navKey(code) {
    const m = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'accept', Space: 'accept', Escape: 'back', KeyP: 'back' };
    if (m[code]) this.navQueue.push(m[code]);
  }

  // --------------------------------------------------------------- pointer look
  _pdown(e) {
    if (e.pointerType === 'touch') { this.touch.active = true; this.lastDevice = 'touch'; }
    else this.lastDevice = 'keyboard';
    if (!this.gameActive) return;
    if (this._drag && e.pointerType === 'touch') return;
    this._drag = { id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
    this.mouseDown = true;
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  }
  _pmove(e) {
    const d = this._drag;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX; d.y = e.clientY;
    const k = (d.touch ? 0.0040 : 0.0038) * this.settings.get('controls.lookSpeed') * (this.settings.get('controls.invertLook') ? -1 : 1);
    this.look.dx += dx * k; this.look.dy += dy * k * (this.settings.get('controls.invertLook') ? 1 : 1);
  }
  _pup(e) {
    if (this._drag && this._drag.id === e.pointerId) { this._drag = null; this.mouseDown = false; }
  }

  // -------------------------------------------------------------------- polling
  _pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let best = null;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      if (!best || (p.index === this.padIndex)) best = p;
    }
    if (best) { this.padIndex = best.index; this.gamepadConnected = true; this.gpName = best.id; }
    return best;
  }
  /** Normalise to {lx,ly,rx,ry,lt,rt,b:[16 bools]} */
  _norm(p) {
    const a = p.axes, b = p.buttons;
    const btn = (i) => !!(b[i] && (b[i].pressed || b[i].value > 0.5));
    const val = (i) => (b[i] ? b[i].value : 0);
    const out = { b: [], lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 };
    if (p.mapping === 'standard' || b.length >= 16) {
      out.lx = a[0] || 0; out.ly = a[1] || 0; out.rx = a[2] || 0; out.ry = a[3] || 0;
      for (let i = 0; i < 17; i++) out.b[i] = btn(i);
      out.lt = val(6); out.rt = val(7);
      if (!(b[6] && b[7])) { out.lt = 0; out.rt = 0; }
    } else {
      // generic fallback: sticks on 0,1 and 2,3 (or 3,4); triggers on axes 2/5 (-1..1) when present
      out.lx = a[0] || 0; out.ly = a[1] || 0;
      if (a.length >= 6) { out.rx = a[3] || 0; out.ry = a[4] || 0; out.lt = ((a[2] || -1) + 1) / 2; out.rt = ((a[5] || -1) + 1) / 2; }
      else { out.rx = a[2] || 0; out.ry = a[3] || 0; }
      for (let i = 0; i < b.length && i < 17; i++) out.b[i] = btn(i);
      if (!out.lt) out.lt = val(6); if (!out.rt) out.rt = val(7);
    }
    return out;
  }

  update(dt) {
    const S = this.settings;
    const dz = S.get('controls.deadzone') ?? DEAD;
    const expo = S.get('controls.expo') ?? 1.4;
    const sens = S.get('controls.sensitivity') ?? 1;
    const pattern = S.get('controls.pattern');
    const c = this.controls;
    // ---- keyboard
    const K = (k) => (this.keys.has(k) ? 1 : 0);
    const shift = K('ShiftLeft') || K('ShiftRight');
    let klx = K('KeyD') - K('KeyA'), kly = K('KeyW') - K('KeyS');
    let krx = (K('ArrowRight') || K('KeyL') ? 1 : 0) - (K('ArrowLeft') || K('KeyJ') ? 1 : 0);
    let kry = (K('ArrowUp') || K('KeyI') ? 1 : 0) - (K('ArrowDown') || K('KeyK') ? 1 : 0);
    let ktl = K('KeyQ') - K('KeyZ'), ktr = K('KeyE') - K('KeyC');
    ktl += K('KeyT') - K('KeyG'); ktr += K('KeyT') - K('KeyG');
    if (shift) {
      // arcade drive on WASD
      const f = kly, t = klx;
      ktl += clamp(f + t, -1, 1); ktr += clamp(f - t, -1, 1);
      klx = 0; kly = 0;
    }
    let kblade = K('KeyR') - K('KeyF');
    let kaux1 = K('KeyM') - K('KeyN'), kaux2 = K('Period') - K('Comma');
    let kact = K('Space');
    // ---- gamepad
    let glx = 0, gly = 0, grx = 0, gry = 0, gtl = 0, gtr = 0, gblade = 0, gaux1 = 0, gaux2 = 0, gact = 0, ghorn = 0;
    let lookStickX = 0, lookStickY = 0, lookHeld = false;
    const p = this._pad();
    let padActive = false;
    if (p) {
      const g = this._norm(p);
      const press = (i) => g.b[i] && !this._prevBtn[i];
      let [lx, ly] = radial(g.lx, g.ly, dz);
      let [rx, ry] = radial(g.rx, g.ry, dz);
      ly = -ly; ry = -ry; // up = +
      const any = Math.abs(lx) + Math.abs(ly) + Math.abs(rx) + Math.abs(ry) + g.lt + g.rt > 0.2 || g.b.some((v, i) => v && !this._prevBtn[i]);
      if (any) { this.lastDevice = 'gamepad'; }
      padActive = true;
      lookHeld = !!g.b[11];
      if (lookHeld) { lookStickX = rx; lookStickY = ry; rx = 0; ry = 0; }
      glx = curve(lx, expo); gly = curve(ly, expo); grx = curve(rx, expo); gry = curve(ry, expo);
      // tracks: triggers forward, bumpers reverse
      const fl = g.lt, fr = g.rt;
      gtl = g.b[4] ? -Math.max(fl, 0.62) : fl;
      gtr = g.b[5] ? -Math.max(fr, 0.62) : fr;
      gtl = curve(gtl, 1.15); gtr = curve(gtr, 1.15);
      gblade = (g.b[12] ? 1 : 0) - (g.b[13] ? 1 : 0);
      gaux1 = (g.b[15] ? 1 : 0) - (g.b[14] ? 1 : 0);
      gaux2 = (g.b[1] ? 1 : 0) - (g.b[2] ? 1 : 0);
      gact = g.b[0] ? 1 : 0;
      ghorn = g.b[10] ? 1 : 0;
      // edge events
      if (this.gameActive) {
        if (press(9)) this.just.add('pause');
        if (g.b[8]) { this._hold.back = (this._hold.back || 0) + dt; if (this._hold.back > 0.7 && !this._hold.backFired) { this._hold.backFired = true; this.just.add('engine'); } }
        else { if (this._hold.back && this._hold.back < 0.7 && !this._hold.backFired) this.just.add('lights'); this._hold.back = 0; this._hold.backFired = false; }
        if (g.b[3]) { this._hold.y = (this._hold.y || 0) + dt; if (this._hold.y > 0.4 && !this._hold.yFired) { this._hold.yFired = true; this.just.add('attachMenu'); } }
        else { if (this._hold.y && this._hold.y < 0.4 && !this._hold.yFired) this.just.add('camera'); this._hold.y = 0; this._hold.yFired = false; }
        if (press(10)) this.just.add('horn_press');
      } else {
        this._padNav(g, dt);
      }
      this._prevBtn = g.b.slice();
      if (this.rumbleT > 0) this.rumbleT -= dt;
    }
    // ---- touch
    const t = this.touch;
    const touchOn = t.active && this.lastDevice === 'touch';
    let tlx = 0, tly = 0, trx = 0, try_ = 0, ttl = 0, ttr = 0;
    if (touchOn) {
      if (t.mode === 'drive') { ttl = t.ly; ttr = t.ry; }
      else { tlx = t.lx; tly = t.ly; trx = t.rx; try_ = t.ry; }
    }
    // ---- merge: take the largest magnitude per channel
    const pick = (...v) => { let b = 0; for (const x of v) if (Math.abs(x) > Math.abs(b)) b = x; return b; };
    const lx = pick(klx, glx, tlx), ly = pick(kly, gly, tly), rx = pick(krx, grx, trx), ry = pick(kry, gry, try_);
    c.raw.lx = lx; c.raw.ly = ly; c.raw.rx = rx; c.raw.ry = ry;
    // lever pattern
    if (pattern === 'sae') { c.boom = -ly; c.swing = lx; c.arm = ry; c.bucket = rx; }
    else { c.arm = ly; c.swing = lx; c.boom = -ry; c.bucket = rx; }
    c.boom *= sens; c.arm *= sens; c.swing *= sens; c.bucket *= sens;
    c.boom = clamp(c.boom, -1, 1); c.arm = clamp(c.arm, -1, 1); c.swing = clamp(c.swing, -1, 1); c.bucket = clamp(c.bucket, -1, 1);
    c.trackL = clamp(pick(ktl, gtl, ttl), -1, 1); c.trackR = clamp(pick(ktr, gtr, ttr), -1, 1);
    c.blade = pick(kblade, gblade, t.blade);
    c.aux1 = pick(kaux1, gaux1, t.aux1); c.aux2 = pick(kaux2, gaux2, t.aux2);
    c.activate = Math.max(kact, gact, t.activate);
    c.horn = Math.max(K('KeyH'), ghorn, t.horn) ? 1 : 0;
    // look
    this.look.stickX = lookStickX; this.look.stickY = lookStickY; this.look.held = lookHeld;
    this.padActive = padActive;
  }

  _padNav(g, dt) {
    const dirs = [[12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']];
    let cur = null;
    for (const [i, name] of dirs) if (g.b[i]) cur = name;
    if (!cur) { const ax = g.lx, ay = g.ly; if (Math.abs(ax) > 0.6 || Math.abs(ay) > 0.6) cur = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'right' : 'left') : (ay > 0 ? 'down' : 'up'); }
    const h = this._navHold;
    if (cur !== h.dir) { h.dir = cur; h.t = 0; h.rep = 0; if (cur) this.navQueue.push(cur); }
    else if (cur) { h.t += dt; if (h.t > 0.4) { h.rep += dt; if (h.rep > 0.12) { h.rep = 0; this.navQueue.push(cur); } } }
    if (g.b[0] && !this._prevBtn[0]) this.navQueue.push('accept');
    if (g.b[1] && !this._prevBtn[1]) this.navQueue.push('back');
    if (g.b[9] && !this._prevBtn[9]) this.navQueue.push('back');
    if (g.b[4] && !this._prevBtn[4]) this.navQueue.push('tabL');
    if (g.b[5] && !this._prevBtn[5]) this.navQueue.push('tabR');
  }

  /** Rumble the gamepad. strong/weak in 0..1, ms duration. */
  rumble(strong, weak, ms = 60) {
    if (!this.settings.get('controls.vibration') || this.lastDevice !== 'gamepad') return;
    const p = this._pad();
    if (!p || !p.vibrationActuator) return;
    if (this.rumbleT > 0 && strong < 0.3) return;
    this.rumbleT = ms / 1000 * 0.5;
    try { p.vibrationActuator.playEffect('dual-rumble', { startDelay: 0, duration: ms, weakMagnitude: clamp(weak, 0, 1), strongMagnitude: clamp(strong, 0, 1) }); } catch (e) { /* ignore */ }
  }
  /** Consume a one-shot action. */
  take(name) { if (this.just.has(name)) { this.just.delete(name); return true; } return false; }
  endFrame() { this.just.clear(); this.look.dx = 0; this.look.dy = 0; this.look.wheel = 0; }
  takeNav() { const q = this.navQueue; this.navQueue = []; return q; }
}
