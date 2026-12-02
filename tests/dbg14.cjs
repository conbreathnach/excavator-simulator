const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await G(() => { __game.settings.set('gameplay.trucks', false); });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const out = await G(() => {
    const w = __game.world, m = w.machine; m.s.engineOn = true; m.s.rpm = 900; __game.engineTimer = 0; w.trucks.enabled = false;
    __game.changeAttachment('forks'); __game.state = 'play'; __game.input.gameActive = true;
    const att = m.attachment, V = m.root.position.constructor;
    const T = { place(x, z, yaw = 0) { m.placeAt(x, z, yaw, w.hf); m.s.swing = 0; m.s.boom = 0.38; m.s.arm = -1.6; m.s.bucket = -0.8; m.updateKinematics(); m.syncRoot(); }, run(s, c) { __game.step(s, c); } };
    const tines = () => { const a = att.group.localToWorld(new V(0.45, -0.9, -0.1)), b = att.group.localToWorld(new V(0.45, -0.9, -1.7)); return { a, b, pitch: Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) }; };
    T.place(-20, 25.5, 0); T.run(0.3, {});
    const rows = [];
    for (let i = 0; i < 16; i++) {
      const before = { boom: m.s.boom, arm: m.s.arm, bucket: m.s.bucket };
      T.run(0.1, i < 6 ? { arm: 0.8 } : { bucket: 1 });
      const q = tines();
      rows.push({ i, ctl: i < 6 ? 'arm' : 'bucket', dBoom: +(m.s.boom - before.boom).toFixed(3), dArm: +(m.s.arm - before.arm).toFixed(3), dBucket: +(m.s.bucket - before.bucket).toFixed(3), pitch: +(q.pitch * 57.3).toFixed(0), tipY: +q.b.y.toFixed(2), g: +w.hf.heightAt(q.b.x, q.b.z).toFixed(2), pen: w.toolPen(m).map((v) => +v.toFixed(2)).join(','), blocked: +m.s.blocked.toFixed(2), machineY: +m.s.y.toFixed(2) });
    }
    return rows;
  });
  for (const r of out) console.log(JSON.stringify(r));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
