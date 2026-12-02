// Camera rig: in-cab first person (head look + bucket tracking + shake), chase, orbit, top-down, tool cam.
import * as THREE from 'three';
import { clamp, damp, smoothstep, DEG } from './util.js';

export const CAM_MODES = ['Cab', 'Chase', 'Orbit', 'Overhead', 'Tool'];

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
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

    const hq = _q;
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
    // shake
    const sh = this.settings.get('gameplay.shake') * this.shake;
    if (sh > 0.001) {
      const a = sh * (this.mode === 0 ? 1 : 0.4);
      cam.position.x += (Math.random() - 0.5) * 0.012 * a; cam.position.y += (Math.random() - 0.5) * 0.012 * a; cam.position.z += (Math.random() - 0.5) * 0.012 * a;
      cam.rotation.x += (Math.random() - 0.5) * 0.006 * a; cam.rotation.z += (Math.random() - 0.5) * 0.004 * a;
    }
    this.firstFrame = false;
  }

  _cab(dt, machine, world, hq) {
    const cam = this.camera, s = machine.s;
    machine.eye.getWorldPosition(this.pos);
    // bucket tracking
    const track = this.settings.get('gameplay.headTrack');
    let ty = 0, tp = -0.05;
    if (track > 0.01) {
      const att = machine.attachment;
      if (att) {
        att.group.updateWorldMatrix(true, false);
        _t.set(0, att.trackY ?? -1.0, 0).applyMatrix4(att.group.matrixWorld);
        _l.copy(_t);
        machine.house.worldToLocal(_l);
        const ex = machine.eye.position;
        const dx = _l.x - ex.x, dy = _l.y - ex.y, dz = _l.z - ex.z;
        const horiz = Math.hypot(dx, dz);
        const front = smoothstep(-0.2, 0.9, -dz / Math.max(0.5, horiz));
        const yawT = -Math.atan2(dx, -dz), pitchT = Math.atan2(dy, horiz);
        ty = clamp(yawT, -1.1, 1.1) * track * front + (-0.0) * (1 - front);
        tp = clamp(pitchT + 0.06, -1.0, 0.42) * track * front - 0.05 * (1 - front);
      }
    }
    // look into the swing a little
    const swayT = clamp(s.vSwing * 0.22, -0.3, 0.3);
    this.sway = damp(this.sway, swayT, 3, dt);
    this.trackYaw = damp(this.trackYaw, ty, this.firstFrame ? 100 : 3.2, dt);
    this.trackPitch = damp(this.trackPitch, tp, this.firstFrame ? 100 : 3.2, dt);
    const yaw = clamp(this.headYaw, -2.1, 2.1) + this.trackYaw + this.sway;
    const pitch = clamp(this.headPitch, -1.2, 1.0) + this.trackPitch;
    _e.set(clamp(pitch, -1.25, 1.1), yaw, 0, 'YXZ');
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
