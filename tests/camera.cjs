// Cab camera stability: through a full dig / swing / dump cycle the view must stay locked to the cab in yaw,
// only ease in pitch toward the tool height, and keep the tool on screen.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ quality: 'low' });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const mode = +(process.env.MODE || 0);
  const r = await page.evaluate((mode) => {
    const g = __game, w = g.world, m = w.machine, s = m.s;
    s.engineOn = true; s.rpm = 1300; g.engineTimer = 0; w.trucks.enabled = false;
    g.rig.setMode(mode);
    const ctl = g.input.controls;
    const V = m.root.position.constructor;
    const cyc = [[1.2, { boom: -0.7 }], [2.5, { arm: -0.8, bucket: -0.9, boom: -0.25 }], [1.5, { bucket: -1 }], [1.5, { boom: 0.9 }], [2.2, { swing: 0.9 }], [1.5, { arm: 0.8, bucket: 0.9 }], [1.5, { bucket: 0.9 }], [2.2, { swing: -0.9 }], [1.3, { boom: -0.9 }], [1.5, { arm: -0.9 }], [1.5, { arm: 0.9 }]];
    let ci = 0, ct = 0;
    const out = { relYawMax: 0, relYawRateMax: 0, pitchMin: 9, pitchMax: -9, pitchRateMax: 0, camPosJump: 0, toolNdcYMin: 9, toolNdcYMax: -9, toolNdcXMin: 9, toolNdcXMax: -9, frames: 0, offscreen: 0 };
    let prevYaw = null, prevPitch = null, prevPos = null;
    const q = new m.root.quaternion.constructor(), e = new (g.camera.rotation.constructor)(), fwd = new V(), tip = new V();
    for (let i = 0; i < 1500; i++) {
      const [dur, c] = cyc[ci];
      for (const k of ['boom', 'arm', 'bucket', 'swing', 'blade']) ctl[k] = c[k] || 0;
      ct += 1 / 60; if (ct > dur) { ct = 0; ci = (ci + 1) % cyc.length; }
      g.frame(1 / 60);
      // camera orientation relative to the cab
      m.house.getWorldQuaternion(q);
      fwd.set(0, 0, -1).applyQuaternion(g.camera.quaternion).applyQuaternion(q.clone().invert());   // camera forward in the cab frame
      const yaw = Math.atan2(-fwd.x, -fwd.z), pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y)));
      if (i > 30) {
        out.relYawMax = Math.max(out.relYawMax, Math.abs(yaw));
        out.pitchMin = Math.min(out.pitchMin, pitch); out.pitchMax = Math.max(out.pitchMax, pitch);
        if (prevYaw !== null) { out.relYawRateMax = Math.max(out.relYawRateMax, Math.abs(yaw - prevYaw) * 60); out.pitchRateMax = Math.max(out.pitchRateMax, Math.abs(pitch - prevPitch) * 60); }
        if (prevPos) out.camPosJump = Math.max(out.camPosJump, g.camera.position.distanceTo(prevPos) * 60);
        // where is the tool on screen?
        m.attachment.tipWorld(tip); tip.project(g.camera);
        out.toolNdcYMin = Math.min(out.toolNdcYMin, tip.y); out.toolNdcYMax = Math.max(out.toolNdcYMax, tip.y);
        out.toolNdcXMin = Math.min(out.toolNdcXMin, tip.x); out.toolNdcXMax = Math.max(out.toolNdcXMax, tip.x);
        if (Math.abs(tip.y) > 1 || Math.abs(tip.x) > 1 || tip.z > 1) out.offscreen++;
        out.frames++;
      }
      prevYaw = yaw; prevPitch = pitch; prevPos = g.camera.position.clone();
    }
    for (const k of Object.keys(out)) if (typeof out[k] === 'number') out[k] = +out[k].toFixed(3);
    out.relYawMaxDeg = +(out.relYawMax * 57.3).toFixed(1); out.pitchMinDeg = +(out.pitchMin * 57.3).toFixed(0); out.pitchMaxDeg = +(out.pitchMax * 57.3).toFixed(0);
    out.pitchRateMaxDegPerS = +(out.pitchRateMax * 57.3).toFixed(0); out.relYawRateMaxDegPerS = +(out.relYawRateMax * 57.3).toFixed(1);
    return out;
  }, mode);
  console.log('mode', mode, JSON.stringify(r));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
