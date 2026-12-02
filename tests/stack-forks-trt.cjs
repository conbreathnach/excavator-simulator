// Pallet forks on a tiltrotator: lift a pallet, rotate it 90 degrees while carrying it, tilt, put it down.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ quality: 'low' });
  const { page } = t;
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await G(() => { __game.settings.set('gameplay.trucks', false); });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const res = await G(() => {
    const g = __game, w = g.world, m = w.machine; m.s.engineOn = true; m.s.rpm = 900; g.engineTimer = 0; w.trucks.enabled = false;
    g.changeLoadout({ adapter: 'trt', tool: 'forks', size: 2 }, { resume: false, quiet: true });
    g.state = 'play'; g.input.gameActive = true; g.ui.hide();
    const att = m.attachment, V = m.root.position.constructor;
    const run = (s, c) => g.step(s, Object.assign({ boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null }, c));
    const tines = () => { const a = att.group.localToWorld(new V(0.45, -0.9, -0.1)), b = att.group.localToWorld(new V(0.45, -0.9, -1.7)); return { a, b, pitch: Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) }; };
    const out = { name: att.name };
    const target = w.physics.bodies.find((b) => b.kind === 'palletBricks' && Math.abs(b.p[2] - 20.4) < 1);
    m.placeAt(target.p[0], target.p[2] + 8.5, 0, w.hf); m.s.swing = 0; m.s.boom = 0.38; m.s.arm = -1.6; m.s.bucket = -0.8; m.updateKinematics(); m.syncRoot(); run(0.3, {});
    run(1.0, { arm: 0.8 });
    const level = (k) => Math.max(-1, Math.min(1, -tines().pitch * k));
    for (let i = 0; i < 100; i++) { const p = tines().pitch; if (Math.abs(p) < 0.01) break; run(0.05, { bucket: -Math.sign(p) * Math.min(1, Math.abs(p) * 5 + 0.05) }); }
    for (let i = 0; i < 300; i++) { const before = m.s.boom; run(0.05, { boom: -0.5, bucket: level(6) }); if (Math.abs(m.s.boom - before) < 1e-5 && i > 5) break; }
    out.tinePitchDeg = +(tines().pitch * 57.3).toFixed(1);
    for (let i = 0; i < 80; i++) { run(0.1, { trackL: 0.35, trackR: 0.35 }); if (tines().b.z < target.p[2] - 0.6) break; }
    run(0.5, {}); run(1.8, { boom: 0.6 }); run(0.8, {});
    const h = () => +(target.p[1] - w.hf.heightAt(target.p[0], target.p[2])).toFixed(2);
    out.lifted = h();
    // rotate the whole fork stack with the tiltrotator while carrying the pallet
    const yaw0 = Math.atan2(target.R[2], target.R[0]);
    run(1.1, { aux2: 1 }); run(0.5, {});
    const yaw1 = Math.atan2(target.R[2], target.R[0]);
    out.rotA = +att.adapter.rotA.toFixed(2); out.palletTurnedDeg = +(Math.abs(((yaw1 - yaw0) * 57.3 + 540) % 360 - 180)).toFixed(0); out.afterRotate = h();
    run(0.8, { aux1: 1 }); run(0.4, {});
    out.tiltA = +att.adapter.tiltA.toFixed(2); out.afterTilt = h();
    run(0.9, { aux1: -1 }); run(0.5, {});
    run(1.2, { aux2: -1 }); run(0.4, {});
    run(1.8, { boom: -0.8 }); run(1.0, {});
    out.lowered = h();
    return out;
  });
  console.log(JSON.stringify(res));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
