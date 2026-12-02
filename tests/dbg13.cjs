const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await G(() => { __game.settings.set('map.id', 'city'); __game.settings.set('map.seed', 4242); __game.settings.set('gameplay.trucks', false); });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play' && __game.world.def.id === 'city', null, { timeout: 180000 });
  const r = await G(() => {
    const w = __game.world, m = w.machine; m.s.engineOn = true; m.s.rpm = 900; __game.engineTimer = 0; w.trucks.enabled = false;
    __game.changeAttachment('forks'); __game.state = 'play'; __game.input.gameActive = true;
    const att = m.attachment, V = m.root.position.constructor;
    const T = { place(x, z) { m.placeAt(x, z, 0, w.hf); m.s.swing = 0; m.s.boom = 0.38; m.s.arm = -1.6; m.s.bucket = -0.8; m.updateKinematics(); m.syncRoot(); }, run(s, c) { __game.step(s, c); } };
    const tines = () => { const a = att.group.localToWorld(new V(0.45, -0.9, -0.1)), b = att.group.localToWorld(new V(0.45, -0.9, -1.7)); return { a, b, pitch: Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) }; };
    T.place(24, 4); T.run(0.2, {}); T.run(1.0, { arm: 0.8 });
    for (let i = 0; i < 80; i++) { const p = tines().pitch; if (Math.abs(p) < 0.03) break; T.run(0.05, { bucket: p < 0 ? 1 : -1 }); }
    const rows = [];
    for (let i = 0; i < 40; i++) {
      const q = tines();
      const before = m.s.boom;
      T.run(0.05, { boom: -0.6, bucket: q.pitch < -0.02 ? 0.3 : q.pitch > 0.02 ? -0.3 : 0 });
      const P = new V(); const pts = att.collisionPoints; const info = [];
      for (let k = 0; k < pts.length; k++) { const p = pts[k]; P.set(p[0], p[1], p[2]).applyMatrix4(m.toolMount.matrixWorld); info.push(+(w.hf.heightAt(P.x, P.z) - (P.y - p[3] * m.S)).toFixed(2)); }
      rows.push({ i, boom: +m.s.boom.toFixed(3), dBoom: +(m.s.boom - before).toFixed(4), pitch: +(q.pitch * 57.3).toFixed(1), tipY: +q.b.y.toFixed(2), baseY: +q.a.y.toFixed(2), gTip: +w.hf.heightAt(q.b.x, q.b.z).toFixed(2), pen: info.join(','), blocked: +m.s.blocked.toFixed(2), hardPen: +w.dig.out.hardPen.toFixed(3) });
    }
    return rows;
  });
  for (const row of r) console.log(JSON.stringify(row));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
