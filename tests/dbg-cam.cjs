const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ quality: 'low' });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const rows = await page.evaluate(() => {
    const g = __game, w = g.world, m = w.machine, s = m.s;
    s.engineOn = true; s.rpm = 1300; g.engineTimer = 0; w.trucks.enabled = false;
    g.rig.setMode(0);
    const ctl = g.input.controls;
    const V = m.root.position.constructor;
    const cyc = [[1.2, { boom: -0.7 }], [2.5, { arm: -0.8, bucket: -0.9, boom: -0.25 }], [1.5, { bucket: -1 }], [1.5, { boom: 0.9 }], [2.2, { swing: 0.9 }]];
    let ci = 0, ct = 0; const out = [];
    const q = new m.root.quaternion.constructor(), fwd = new V(), tip = new V(), loc = new V();
    for (let i = 0; i < 540; i++) {
      const [dur, c] = cyc[ci];
      for (const k of ['boom', 'arm', 'bucket', 'swing', 'blade']) ctl[k] = c[k] || 0;
      ct += 1 / 60; if (ct > dur) { ct = 0; ci = (ci + 1) % cyc.length; }
      g.frame(1 / 60);
      if (i % 30 === 0) {
        m.house.getWorldQuaternion(q);
        fwd.set(0, 0, -1).applyQuaternion(g.camera.quaternion).applyQuaternion(q.clone().invert());
        m.attachment.tipWorld(tip); loc.copy(tip); m.house.worldToLocal(loc);
        const ex = m.eye.position;
        out.push({ i, ph: ci, relYawDeg: +(Math.atan2(-fwd.x, -fwd.z) * 57.3).toFixed(1), relPitchDeg: +(Math.asin(fwd.y) * 57.3).toFixed(1), trackPitchDeg: +(g.rig.trackPitch * 57.3).toFixed(1), headYaw: +g.rig.headYaw.toFixed(2), headPitch: +g.rig.headPitch.toFixed(2), toolLocal: [loc.x - ex.x, loc.y - ex.y, loc.z - ex.z].map((v) => +v.toFixed(2)), eye: [ex.x, ex.y, ex.z].map((v) => +v.toFixed(2)), swing: +s.swing.toFixed(2) });
      }
    }
    return out;
  });
  for (const r of rows) console.log(JSON.stringify(r));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
