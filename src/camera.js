// Camera rig: in-cab first person (head look + bucket tracking + shake), chase, orbit, top-down, tool cam.
import * as THREE from 'three';
import { clamp, damp, smoothstep, DEG } from './util.js';

export const CAM_MODES = ['Cab', 'Chase', 'Orbit', 'Overhead', 'Tool'];

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _hq = new THREE.Quaternion();     // the cab's world rotation (kept apart from the scratch quaternion _q)
const _e = new THREE.Euler();
const _t = new THREE.Vector3();
const _l = new THREE.Vector3();
const _x = new THREE.Vector3();
const _m = new THREE.Matrix4();

export class CameraRig {
  constructor(camera, settings) {
    this.camera = camera;
    this.settings = settings;
    this.mode = 0;
    this.headYaw = 0; this.headPitch = 0;
    this.trackYaw = 0; this.trackPitch = 0;
    this.orbitYaw = 0.65; this.orbitPitch = 0.36;
    this.dist = 13;
    this.topDist = 38;
    this.fov = settings.get('fov');
    this.target = new THREE.Vector3();
    this.pos = new THREE.Vector3();
    this.idle = 0;
    this.shake = 0;
    this.t = 0;
    this.smooth = new THREE.Vector3();
    this.firstFrame = true;
    this.sway = 0;
    this.shT = 0; this.kick = 0;
  }
  setMode(m) {
    this.mode = ((m % CAM_MODES.length) + CAM_MODES.length) % CAM_MODES.length;
    this.camera.near = this.mode === 0 ? 0.07 : 0.25;
    this.camera.updateProjectionMatrix();
    this.firstFrame = true;
    this.headYaw = this.headPitch = 0;
  }
  cycle(dir = 1) { this.setMode(this.mode + dir); }

  update(dt, machine, input, world) {
    const cam = this.camera;
    const look = input.look;
    this.t += dt;
    const S = machine.S;
    const lookSpeed = this.settings.get('controls.lookSpeed');
    const invert = this.settings.get('controls.invertLook') ? -1 : 1;
    // ---- manual look input
    let manual = false;
    if (look.dx || look.dy) { manual = true; }
    if (this.mode === 0) {
      this.headYaw -= look.dx;
      this.headPitch -= look.dy * invert;
      if (look.held) { this.headYaw -= look.stickX * dt * 2.4 * lookSpeed; this.headPitch += look.stickY * dt * 1.8 * lookSpeed * invert; manual = true; }
      this.fov = clamp(this.fov + look.wheel * 3, 40, 100);
    } else {
      this.orbitYaw -= look.dx; this.orbitPitch = clamp(this.orbitPitch + look.dy * invert, 0.06, 1.35);
      if (look.held) { this.orbitYaw -= look.stickX * dt * 2.0 * lookSpeed; this.orbitPitch = clamp(this.orbitPitch + look.stickY * dt * 1.2 * lookSpeed, 0.06, 1.35); manual = true; }
      if (this.mode === 3) this.topDist = clamp(this.topDist * (1 + look.wheel * 0.08), 12, 120);
      else this.dist = clamp(this.dist * (1 + look.wheel * 0.08), 5, 40);
    }
    if (manual) this.idle = 0; else this.idle += dt;
    if (this.mode === 0 && this.idle > 1.5) { const k = Math.exp(-0.9 * dt); this.headYaw *= k; this.headPitch *= k; }
    if (this.mode === 1 && this.idle > 5) { this.orbitYaw = damp(this.orbitYaw, 0.65, 0.4, dt); this.orbitPitch = damp(this.orbitPitch, 0.36, 0.4, dt); }
    if (input.take && input.take('resetView')) { this.headYaw = this.headPitch = 0; this.orbitYaw = 0.65; this.orbitPitch = 0.36; this.fov = this.settings.get('fov'); }

    const hq = _hq;
    machine.house.getWorldQuaternion(hq);
    _e.setFromQuaternion(hq, 'YXZ');
    const houseYaw = _e.y;
    machine.root.getWorldPosition(this.target);
    const base = this.target;

    if (this.mode === 0) this._cab(dt, machine, world, hq);
    else if (this.mode === 3) this._top(dt, machine, base);
    else if (this.mode === 4) this._tool(dt, machine, houseYaw);
    else this._chase(dt, machine, base, this.mode === 1 ? houseYaw : null, S);

    // field of view
    const fovT = this.mode === 0 ? this.fov : this.settings.get('fov') + 4;
    if (Math.abs(cam.fov - fovT) > 0.01) { cam.fov = damp(cam.fov, fovT, 8, dt); cam.updateProjectionMatrix(); }
    // vibration: smooth (sum of slow sines) instead of per-frame noise, so the picture hums rather than jitters
    const sh = this.settings.get('gameplay.shake') * this.shake;
    this.kick = Math.max(0, this.kick - dt * 3.2);
    if (sh > 0.001 || this.kick > 0.001) {
      const t = (this.shT += dt), a = (sh + this.kick) * (this.mode === 0 ? 1 : 0.35);
      const n1 = Math.sin(t * 17.3) * 0.6 + Math.sin(t * 9.1 + 1.7) * 0.4, n2 = Math.sin(t * 13.7 + 0.6) * 0.6 + Math.sin(t * 7.3 + 2.9) * 0.4, n3 = Math.sin(t * 11.1 + 4.1) * 0.7 + Math.sin(t * 5.9) * 0.3;
      cam.position.x += n1 * 0.0030 * a; cam.position.y += n2 * 0.0030 * a; cam.position.z += n3 * 0.0030 * a;
      cam.rotateX(n2 * 0.0016 * a); cam.rotateZ(n1 * 0.0010 * a);
    }
    this.firstFrame = false;
  }

  /**
   * In-cab view. The eye is bolted to the cab, so the view turns, tilts and rolls with the house exactly like sitting in it.
   * Yaw is never steered automatically; only the pitch eases toward the height of the working tool (strength = "Look at tool").
   */
  _cab(dt, machine, world, hq) {
    const cam = this.camera;
    machine.eye.getWorldPosition(this.pos);
    const track = this.settings.get('gameplay.headTrack');
    let target = -0.06;                                   // resting glance: slightly down
    const att = machine.attachment;
    if (track > 0.01 && att) {
      att.tipWorld(_t);
      _l.copy(_t);
      machine.house.worldToLocal(_l);                     // cab frame: forward is -z, up is +y
      const ex = machine.eye.position;
      const dy = _l.y - ex.y, ahead = Math.max(0.0, -(_l.z - ex.z)), side = _l.x - ex.x;
      const horiz = Math.max(0.8, Math.hypot(ahead, side));
      const raw = Math.atan2(dy, horiz) + 0.05;
      target = clamp(raw, -1.05, 0.42) * track + target * (1 - track);
    }
    // ease toward the tool height; a dead band keeps tiny bucket jiggles from moving the picture
    if (this.firstFrame) this.trackPitch = target;
    else {
      const err = target - this.trackPitch, dead = 0.012;
      const e = Math.abs(err) < dead ? 0 : err - Math.sign(err) * dead;
      this.trackPitch += e * (1 - Math.exp(-2.6 * dt));
    }
    const yaw = clamp(this.headYaw, -2.2, 2.2);
    const pitch = clamp(this.headPitch, -1.2, 1.0) + this.trackPitch;
    _e.set(clamp(pitch, -1.3, 1.15), yaw, 0, 'YXZ');
    _q.setFromEuler(_e);
    cam.position.copy(this.pos);
    cam.quaternion.copy(hq).multiply(_q);
  }

  _chase(dt, machine, base, houseYaw, S) {
    const cam = this.camera;
    const tgt = _t.set(base.x, base.y + 2.2 * S, base.z);
    if (this.firstFrame) this.smooth.copy(tgt); else this.smooth.lerp(tgt, 1 - Math.exp(-6 * dt));
    const yaw = (houseYaw ?? 0) + this.orbitYaw;
    const d = this.dist * Math.max(0.7, S);
    const cp = Math.cos(this.orbitPitch), sp = Math.sin(this.orbitPitch);
    _p.set(this.smooth.x + Math.sin(yaw) * cp * d, this.smooth.y + sp * d, this.smooth.z + Math.cos(yaw) * cp * d);
    const world = this._world;
    if (world) { const h = world.hf.heightAt(_p.x, _p.z) + 0.9; if (_p.y < h) _p.y = h; }
    if (this.firstFrame) this.pos.copy(_p); else this.pos.lerp(_p, 1 - Math.exp(-9 * dt));
    cam.position.copy(this.pos);
    cam.lookAt(this.smooth);
  }

  _top(dt, machine, base) {
    const cam = this.camera;
    const tgt = _t.set(base.x, base.y, base.z);
    if (this.firstFrame) this.smooth.copy(tgt); else this.smooth.lerp(tgt, 1 - Math.exp(-6 * dt));
    const yaw = this.orbitYaw;
    cam.position.set(this.smooth.x + Math.sin(yaw) * 6, this.smooth.y + this.topDist, this.smooth.z + Math.cos(yaw) * 6);
    cam.lookAt(this.smooth.x, this.smooth.y, this.smooth.z);
  }

  _tool(dt, machine, houseYaw) {
    const cam = this.camera;
    const att = machine.attachment;
    if (!att) return this._chase(dt, machine, machine.root.position, houseYaw, machine.S);
    att.group.updateWorldMatrix(true, false);
    _t.set(0, att.trackY ?? -1.0, 0).applyMatrix4(att.group.matrixWorld);
    if (this.firstFrame) this.smooth.copy(_t); else this.smooth.lerp(_t, 1 - Math.exp(-8 * dt));
    const S = machine.S;
    const yaw = houseYaw + 1.57 + this.orbitYaw - 0.65;
    const d = Math.max(4, this.dist * 0.42) * Math.max(0.7, S);
    _p.set(this.smooth.x + Math.sin(yaw) * d, this.smooth.y + 1.6 * S, this.smooth.z + Math.cos(yaw) * d);
    const world = this._world;
    if (world) { const h = world.hf.heightAt(_p.x, _p.z) + 0.6; if (_p.y < h) _p.y = h; }
    cam.position.copy(_p);
    cam.lookAt(this.smooth.x, this.smooth.y + 0.3, this.smooth.z);
  }
  setWorld(w) { this._world = w; }
}
