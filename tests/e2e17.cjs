// Thumb (log), tiltrotator (tilt/rotate), forks (pipe / log carry).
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
      lowerTo(h = 0.05, extra = {}) { for (let i = 0; i < 240; i++) { const v = T.tip(); if (v.y < w.hf.heightAt(v.x, v.z) + h) return true; T.run(0.05, Object.assign({ boom: -0.7 }, extra)); } return false; },
    };
  });
  // ---------------- thumb + log
  let r = await G(() => {
    __game.changeAttachment('gpthumb'); __game.state = 'play'; __game.input.gameActive = true;
    const w = __game.world, m = w.machine, att = m.attachment;
    T.place(24, 4); T.run(0.2, {});
    T.lowerTo(0.05);
    const probe = att.group.localToWorld(new (m.root.position.constructor)(0, -0.95, 0.15));
    const log = w.props.prop('log', probe.x, probe.z, { drop: 0.3 }); T.run(1.2, {});
    const d0 = Math.hypot(log.p[0] - probe.x, log.p[1] - probe.y, log.p[2] - probe.z);
    T.run(1.8, { aux1: -1 });
    const held = !!att.grabber.held, open = +att.thumbOpen.toFixed(2);
    T.run(1.6, { boom: 0.9 });
    const lifted = +(log.p[1] - w.hf.heightAt(log.p[0], log.p[2])).toFixed(2);
    T.run(1.2, { aux1: 1 }); T.run(1.5, {});
    const rel = !att.grabber.held;
    w.physics.removeBody(log);
    return { d0: +d0.toFixed(2), held, thumbOpen: open, liftedAbove: lifted, releasedAfterOpen: rel };
  });
  console.log('thumb+log          ', JSON.stringify(r));
  // ---------------- tiltrotator
  r = await G(() => {
    __game.changeAttachment('trt'); __game.state = 'play'; __game.input.gameActive = true;
    const w = __game.world, m = w.machine, att = m.attachment;
    T.place(24, 4); T.run(0.2, {});
    const out = {};
    T.run(1.0, { aux1: 1 }); out.tiltR = +att.tiltA.toFixed(2);
    T.run(2.0, { aux1: -1 }); out.tiltL = +att.tiltA.toFixed(2);
    T.run(1.0, { aux1: 1 }); out.tiltBack = +att.tiltA.toFixed(2);
    T.run(1.0, { aux2: 1 }); out.rotA = +att.rotA.toFixed(2);
    T.run(2.0, { aux2: 1 }); out.rotA2 = +att.rotA.toFixed(2);
    // tip position relative to the machine changes with rotation
    const a = T.tip(); T.run(1.5, { aux2: 1 }); const b = T.tip();
    out.tipMove = +Math.hypot(a.x - b.x, a.z - b.z).toFixed(2);
    // dig with a tilted bucket: should still gather soil
    att.tiltA = 0.5; att.rotA = 0; T.run(0.2, {});
    T.lowerTo(0.0);
    T.run(1.6, { arm: -0.8, bucket: -0.8, boom: -0.25 });
    out.digLoad = +w.dig.load.total.toFixed(2);
    return out;
  });
  console.log('tiltrotator        ', JSON.stringify(r));
  // ---------------- forks + pallets (tines levelled with the bucket lever first)
  for (const kind of ['palletBricks', 'palletBags']) {
    r = await G((kind) => {
      __game.changeAttachment('forks'); __game.state = 'play'; __game.input.gameActive = true;
      const w = __game.world, m = w.machine, att = m.attachment, V = m.root.position.constructor;
      T.place(24, 4); T.run(0.2, {});
      const tines = () => { const a = att.group.localToWorld(new V(0.45, -0.9, -0.1)), b = att.group.localToWorld(new V(0.45, -0.9, -1.7)); return { a, b, pitch: Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) }; };
      T.run(1.0, { arm: 0.8 });
      for (let i = 0; i < 80; i++) { const p = tines().pitch; if (Math.abs(p) < 0.03) break; T.run(0.05, { bucket: p < 0 ? 1 : -1 }); }
      // lower until the tines ride on the ground (ground contact now stops the boom), staying level
      let lowered = 0;
      for (let i = 0; i < 200; i++) { const q = tines(); const before = m.s.boom; T.run(0.05, { boom: -0.6, bucket: q.pitch < -0.02 ? 0.3 : q.pitch > 0.02 ? -0.3 : 0 }); if (Math.abs(m.s.boom - before) < 1e-5 && i > 5) { lowered = i; break; } }
      const q0 = tines(); const g0 = w.hf.heightAt(q0.b.x, q0.b.z);
      const out = { tinePitchDeg: +(q0.pitch * 57.3).toFixed(1), tineBottomAboveGround: +(q0.b.y - 0.06 - g0).toFixed(3), loweringStoppedAtStep: lowered };
      // pallet ahead, centred between the tines
      const cx = (q0.a.x + att.group.localToWorld(new V(-0.45, -0.9, -0.1)).x) / 2;
      const b = w.props.prop(kind, cx, q0.b.z - 1.0, { yaw: 0, drop: 0.0 }); T.run(1.5, {});
      out.palletY = +(b.p[1] - w.hf.heightAt(b.p[0], b.p[2])).toFixed(2);
      const z0 = b.p[2];
      T.run(2.4, { trackL: 0.5, trackR: 0.5 }); T.run(0.5, {});
      out.pushed = +(z0 - b.p[2]).toFixed(2);
      out.machineMoved = +(4 - m.s.z).toFixed(2);
      const rel = att.group.worldToLocal(new V(b.p[0], b.p[1], b.p[2]));
      out.palletInForkFrame = [rel.x, rel.y, rel.z].map((v) => +v.toFixed(2));
      T.run(1.8, { boom: 0.9 }); T.run(0.8, {});
      out.liftedAbove = +(b.p[1] - w.hf.heightAt(b.p[0], b.p[2])).toFixed(2);
      // tilt back a little and carry: swing
      T.run(1.5, { swing: 0.7 }); T.run(0.5, {});
      out.stillOnForks = +(b.p[1] - w.hf.heightAt(b.p[0], b.p[2])).toFixed(2);
      w.physics.removeBody(b);
      return out;
    }, kind);
    console.log(('forks + ' + kind).padEnd(22), JSON.stringify(r));
  }
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n')); else console.log('no errors');
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
