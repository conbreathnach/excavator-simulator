// Pallet forks on flat ground in the countryside: pick up the real pad pallets.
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
    const tines = () => { const a = att.group.localToWorld(new V(0.45, -0.9, -0.1)), b = att.group.localToWorld(new V(0.45, -0.9, -1.7)), c = att.group.localToWorld(new V(-0.45, -0.9, -1.7)); return { a, b, c, pitch: Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) }; };
    const pallets = w.physics.bodies.filter((b) => b.kind === 'palletBricks' || b.kind === 'palletBags');
    const res = { pallets: pallets.map((b) => ({ kind: b.kind, p: b.p.map((v) => +v.toFixed(2)), asleep: b.asleep })) };
    const target = pallets.find((b) => b.kind === 'palletBricks');
    // approach the first pallet head-on
    T.place(target.p[0], target.p[2] + 8.5, 0); T.run(0.3, {});
    T.run(1.0, { arm: 0.8 });
    const level = (k = 5) => Math.max(-1, Math.min(1, -tines().pitch * k));
    for (let i = 0; i < 100; i++) { const p = tines().pitch; if (Math.abs(p) < 0.01) break; T.run(0.05, { bucket: -Math.sign(p) * Math.min(1, Math.abs(p) * 5 + 0.05) }); }
    for (let i = 0; i < 300; i++) { const before = m.s.boom; T.run(0.05, { boom: -0.5, bucket: level(6) }); if (Math.abs(m.s.boom - before) < 1e-5 && i > 5) break; }
    const q0 = tines(); const g = w.hf.heightAt(q0.b.x, q0.b.z);
    res.tines = { pitchDeg: +(q0.pitch * 57.3).toFixed(1), tipBottomAboveGround: +(q0.b.y - 0.06 - g).toFixed(3), otherTipBottomAboveGround: +(q0.c.y - 0.06 - w.hf.heightAt(q0.c.x, q0.c.z)).toFixed(3), roll: +(m.s.roll * 57.3).toFixed(1), pitchMachine: +(m.s.pitch * 57.3).toFixed(1) };
    // line up laterally: steer so the tine centre x matches the pallet x
    const cx = (q0.b.x + q0.c.x) / 2;
    res.lateralOffset = +(cx - target.p[0]).toFixed(2);
    const z0 = target.p[2];
    for (let i = 0; i < 60; i++) { T.run(0.1, { trackL: 0.35, trackR: 0.35 }); if (tines().b.z < target.p[2] - 0.2) break; }
    T.run(0.5, {});
    const rel = att.group.worldToLocal(new V(target.p[0], target.p[1], target.p[2]));
    res.afterDrive = { pushed: +(z0 - target.p[2]).toFixed(2), palletInForkFrame: [rel.x, rel.y, rel.z].map((v) => +v.toFixed(2)), palletY: +(target.p[1] - w.hf.heightAt(target.p[0], target.p[2])).toFixed(2) };
    T.run(1.8, { boom: 0.6 }); T.run(0.8, {});
    __game.rig.setMode(2); __game.ui.hud.classList.remove('hidden'); __game.step(0.3, {});
    res.lifted = +(target.p[1] - w.hf.heightAt(target.p[0], target.p[2])).toFixed(2);
    T.run(1.5, { swing: 0.7 }); T.run(0.5, {});
    res.carried = +(target.p[1] - w.hf.heightAt(target.p[0], target.p[2])).toFixed(2);
    T.run(1.8, { boom: -0.8 }); T.run(1.0, {});
    res.lowered = +(target.p[1] - w.hf.heightAt(target.p[0], target.p[2])).toFixed(2);
    return res;
  });
  await page.waitForTimeout(1200); await page.screenshot({ path: 'tests/out/forks_pallet.png' });
  console.log(JSON.stringify(out));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n')); else console.log('no errors');
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
