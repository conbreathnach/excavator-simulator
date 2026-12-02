// Breakdown of per-frame JS cost by subsystem during digging (wraps methods with timers).
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ viewport: { width: 844, height: 390 }, dpr: 1 });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const r = await page.evaluate(async () => {
    const g = __game;
    g.settings.set('autoRes', false);
    g.state = 'play'; g.input.gameActive = true; g.ui.hide(); g.ui.hud.classList.remove('hidden');
    const s = g.world.machine.s; s.engineOn = true; s.rpm = 1400; g.engineTimer = 0;
    const acc = {}, cnt = {};
    const wrap = (obj, name, label) => { const f = obj[name].bind(obj); obj[name] = (...a) => { const t0 = performance.now(); const r = f(...a); const d = performance.now() - t0; acc[label] = (acc[label] || 0) + d; (acc[label + ':max'] = Math.max(acc[label + ':max'] || 0, d)); cnt[label] = (cnt[label] || 0) + 1; return r; }; };
    const w = g.world;
    wrap(w, 'update', 'world.update'); wrap(w, 'visuals', 'world.visuals'); wrap(g.rig, 'update', 'rig.update'); wrap(g.ui, 'updateHUD', 'ui.updateHUD'); wrap(g.minimap, 'update', 'minimap.update');
    wrap(g, 'audioTick', 'audioTick'); wrap(g, 'hud', 'game.hud'); wrap(g, 'feedback', 'feedback'); wrap(w.machine, 'updateMonitor', 'monitor');
    wrap(w.tr, 'update', 'terrain.render.update'); wrap(w.decor, 'update', 'decor.update'); wrap(w.debris, 'update', 'debris.update'); wrap(w.physics, 'step', 'physics.step'); wrap(w.dig, 'update', 'dig.update'); wrap(w.machine, 'update', 'machine.update');
    const cyc = [[1.2, { boom: -0.7 }], [2.5, { arm: -0.8, bucket: -0.9, boom: -0.25 }], [1.5, { bucket: -1 }], [1.5, { boom: 0.9 }], [2.2, { swing: 0.9 }], [1.5, { arm: 0.8, bucket: 0.9 }], [2.2, { swing: -0.9 }], [1.3, { boom: -0.9 }]];
    let ci = 0, ct = 0; const ctl = g.input.controls; const N = 240;
    for (let i = 0; i < N; i++) {
      const [dur, c] = cyc[ci];
      for (const k of ['boom', 'arm', 'bucket', 'swing', 'blade']) ctl[k] = c[k] || 0;
      ct += 1 / 60; if (ct > dur) { ct = 0; ci = (ci + 1) % cyc.length; }
      g.frame(1 / 60);
    }
    const out = {};
    for (const k of Object.keys(cnt)) out[k] = { avgMs: +(acc[k] / N).toFixed(3), maxMs: +acc[k + ':max'].toFixed(1), calls: cnt[k] };
    return out;
  });
  const rows = Object.entries(r).sort((a, b) => b[1].avgMs - a[1].avgMs);
  for (const [k, v] of rows) console.log(k.padEnd(22), JSON.stringify(v));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.slice(0, 6).join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
