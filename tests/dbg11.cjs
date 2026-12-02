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
    const tines = () => { const a = att.group.localToWorld(new V(0.45, -0.9, -0.1)), b = att.group.localToWorld(new V(0.45, -0.9, -1.7)); return { base: [a.x, a.y, a.z].map((v) => +v.toFixed(2)), tip: [b.x, b.y, b.z].map((v) => +v.toFixed(2)), pitchDeg: +(Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) * 57.3).toFixed(0) }; };
    T.place(24, 4); T.run(0.2, {});
    const out = { start: tines(), bucketVal: +m.s.bucket.toFixed(2) };
    out.series = [];
    for (const bc of [1, 1, 1, -1, -1, -1, -1, -1]) { T.run(0.6, { bucket: bc }); out.series.push({ bucket: +m.s.bucket.toFixed(2), pitchDeg: tines().pitchDeg }); }
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
