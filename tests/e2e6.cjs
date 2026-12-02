const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 120000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 120000 });
  const G = (fn, a) => page.evaluate(fn, a);
  await G(() => {
    const w = __game.world; w.trucks.enabled = false; const m = w.machine; m.s.engineOn = true; m.s.rpm = 900; __game.engineTimer = 0;
    window.T = { place(x, z) { m.placeAt(x, z, 0, w.hf); m.s.swing = 0; m.s.boom = 0.38; m.s.arm = -1.6; m.s.bucket = -0.8; m.updateKinematics(); m.syncRoot(); },
      att(id) { __game.changeAttachment(id); __game.state = 'play'; __game.input.gameActive = true; },
      tip() { const v = new (m.root.position.constructor)(); m.attachment.tipWorld(v); return v; },
      lower(sec = 8, extra = {}) { for (let i = 0; i < sec * 20; i++) { const v = T.tip(); if (v.y < w.hf.heightAt(v.x, v.z) + 0.04) return true; __game.step(0.05, Object.assign({ boom: -0.7 }, extra)); } return false; } };
  });
  // auger: a stable hole
  await G(() => { T.place(0, 4); T.att('auger'); T.lower(8, { arm: 0.2 }); });
  await G(() => __game.step(5, { activate: 1, boom: -0.1, arm: 0 }));
  console.log('auger hole', JSON.stringify(await G(() => { const hf = __game.world.hf, v = T.tip(); let best = 0; for (let dz = -1; dz <= 1; dz += 0.5) for (let dx = -1; dx <= 1; dx += 0.5) { const idx = hf.nearestIdx(v.x + dx, v.z + dz); best = Math.max(best, hf.h0[idx] - hf.h[idx]); } return { maxDepth: +best.toFixed(2), tipY: +v.y.toFixed(2), locked: Array.from(hf.lock).reduce((a, b) => a + b, 0) }; })));
  await G(() => __game.step(3, {}));   // wait: the hole must stay open
  console.log('hole after waiting', JSON.stringify(await G(() => { const hf = __game.world.hf, v = T.tip(); let best = 0; for (let dz = -1; dz <= 1; dz += 0.5) for (let dx = -1; dx <= 1; dx += 0.5) { const idx = hf.nearestIdx(v.x + dx, v.z + dz); best = Math.max(best, hf.h0[idx] - hf.h[idx]); } return +best.toFixed(2); })));
  // compactor on the loose sand heap (heap C at -20,15)
  await G(() => { T.place(-20, 21); T.att('compactor'); });
  console.log('compactor lowered', await G(() => T.lower(8, { arm: 0.0 })));
  const c0 = await G(() => { const hf = __game.world.hf, v = T.tip(); const i = hf.nearestIdx(v.x, v.z); return { h: +hf.h[i].toFixed(2), loose: +(hf.h[i] - hf.g[i]).toFixed(2), tipY: +v.y.toFixed(2) }; });
  await G(() => __game.step(4, { activate: 1, boom: -0.3 }));
  const c1 = await G(() => { const hf = __game.world.hf, v = T.tip(); const i = hf.nearestIdx(v.x, v.z); return { h: +hf.h[i].toFixed(2), loose: +(hf.h[i] - hf.g[i]).toFixed(2), tipY: +v.y.toFixed(2), mat: hf.surfaceMatIdx(i), blocked: +__game.world.machine.s.blocked.toFixed(2) }; });
  console.log('compactor', JSON.stringify(c0), JSON.stringify(c1));
  // magnet + barrel
  await G(() => { T.place(24, 4); T.att('magnet'); T.lower(8, { arm: 0.2 }); const v = T.tip(); window.__b = __game.world.props.prop('barrel', v.x, v.z, { drop: 0.3 }); __game.step(1, {}); });
  await G(() => __game.step(1.2, { activate: 1 }));
  console.log('magnet held', JSON.stringify(await G(() => ({ held: !!__game.world.machine.attachment.grabber.held, grabbed: __b.grabbed }))));
  await G(() => __game.step(1.2, { boom: 1, activate: 1 }));
  console.log('magnet lift', JSON.stringify(await G(() => ({ y: +__b.p[1].toFixed(2), grabbed: __b.grabbed }))));
  await G(() => __game.step(1.2, { activate: 0 }));
  console.log('magnet release', JSON.stringify(await G(() => ({ y: +__b.p[1].toFixed(2), grabbed: __b.grabbed }))));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
