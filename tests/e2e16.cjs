// Magnet pick-up variants: barrel under the plate, offset barrel, lying steel pipe; lift, carry, release.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await G(() => { __game.settings.set('map.id', 'city'); __game.settings.set('map.seed', 4242); __game.settings.set('gameplay.trucks', false); });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play' && __game.world.def.id === 'city', null, { timeout: 180000 });
  await G(() => {
    const w = __game.world, m = w.machine; m.s.engineOn = true; m.s.rpm = 900; __game.engineTimer = 0; w.trucks.enabled = false;
    window.T = {
      place(x, z, yaw = 0) { m.placeAt(x, z, yaw, w.hf); m.s.swing = 0; m.s.boom = 0.38; m.s.arm = -1.6; m.s.bucket = -0.8; m.updateKinematics(); m.syncRoot(); },
      tip() { const v = new m.root.position.constructor(); m.attachment.tipWorld(v); return v; },
      run(sec, c) { __game.step(sec, c); },
    };
    __game.changeAttachment('magnet'); __game.state = 'play'; __game.input.gameActive = true;
  });
  const variants = [['barrel under plate', 'barrel', 0, 0], ['barrel offset 0.6 m', 'barrel', 0.6, 0], ['barrel offset 1.0 m', 'barrel', 1.0, 0], ['steel pipe lying', 'pipeS', 0, 0.3]];
  for (const [name, kind, ox, oz] of variants) {
    const r = await G(([kind, ox, oz]) => {
      T.place(24, 4); T.run(0.2, {});
      const w = __game.world, m = w.machine;
      // lower to just above the ground and look where the tip is
      for (let i = 0; i < 200; i++) { const v = T.tip(); if (v.y < w.hf.heightAt(v.x, v.z) + 0.05) break; T.run(0.05, { boom: -0.7 }); }
      const v = T.tip();
      const b = w.props.prop(kind, v.x + ox, v.z + oz, { drop: 0.3 }); T.run(1.2, {});
      const d0 = Math.hypot(b.p[0] - v.x, b.p[1] - v.y, b.p[2] - v.z);
      let grabbedAt = -1;
      for (let i = 0; i < 60; i++) { T.run(0.05, { activate: 1 }); if (b.grabbed && grabbedAt < 0) grabbedAt = +(i * 0.05).toFixed(2); }
      const held = b.grabbed;
      // lift
      T.run(1.6, { activate: 1, boom: 0.9 });
      const lifted = +(b.p[1] - w.hf.heightAt(b.p[0], b.p[2])).toFixed(2);
      T.run(1.0, { activate: 1, swing: 0.8 });
      const carried = b.grabbed;
      // release
      T.run(0.3, {});
      T.run(2.0, {});
      const rel = !b.grabbed, fell = +(b.p[1] - w.hf.heightAt(b.p[0], b.p[2])).toFixed(2);
      // reset: remove the body
      w.physics.removeBody(b);
      return { d0: +d0.toFixed(2), held, grabbedAt, liftedAbove: lifted, carried, released: rel, restH: fell };
    }, [kind, ox, oz]);
    console.log(name.padEnd(22), JSON.stringify(r));
  }
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n')); else console.log('no errors');
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
