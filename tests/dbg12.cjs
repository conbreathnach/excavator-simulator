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
    T.place(24, 4); T.run(0.2, {});
    T.run(1.0, { arm: 0.8 });
    for (let i = 0; i < 80; i++) { const p = tines().pitch; if (Math.abs(p) < 0.04) break; T.run(0.05, { bucket: p < 0 ? 1 : -1 }); }
    for (let i = 0; i < 160; i++) { const q = tines(), g = w.hf.heightAt(q.b.x, q.b.z); if (q.b.y < g + 0.05 || q.a.y < g + 0.05) break; T.run(0.05, { boom: -0.6, bucket: q.pitch < -0.03 ? 0.4 : q.pitch > 0.03 ? -0.4 : 0 }); }
    const q0 = tines();
    const out = { machine0: [m.s.x, m.s.z].map((v) => +v.toFixed(2)), yaw: +m.s.yaw.toFixed(2), tineBase: [q0.a.x, q0.a.y, q0.a.z].map((v) => +v.toFixed(2)), tineTip: [q0.b.x, q0.b.y, q0.b.z].map((v) => +v.toFixed(2)), ground: +w.hf.heightAt(q0.b.x, q0.b.z).toFixed(2) };
    const b = w.props.prop('log', 24.0, q0.b.z - 1.2, { drop: 0.2, yaw: 1.5708 }); T.run(1.5, {});
    out.log0 = b.p.map((v) => +v.toFixed(2));
    const trace = [];
    for (let i = 0; i < 12; i++) { T.run(0.2, { trackL: 0.5, trackR: 0.5 }); const q = tines(); trace.push({ mz: +m.s.z.toFixed(2), speed: +m.s.speed.toFixed(2), blocked: +m.s.blocked.toFixed(2), tipZ: +q.b.z.toFixed(2), tipY: +q.b.y.toFixed(2), gTip: +w.hf.heightAt(q.b.x, q.b.z).toFixed(2), aY: +q.a.y.toFixed(2), boom: +m.s.boom.toFixed(2), logX: +b.p[0].toFixed(2), logZ: +b.p[2].toFixed(2), logY: +b.p[1].toFixed(2) }); }
    out.trace = trace;
    out.kin = w.physics.kin.map((k) => k && k.on ? { c: k.c.map((v) => +v.toFixed(2)), h: k.h.map((v) => +v.toFixed(2)) } : null).filter(Boolean);
    return out;
  });
  console.log(JSON.stringify(r, null, 0).replace(/\},\{/g, '},\n{'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
