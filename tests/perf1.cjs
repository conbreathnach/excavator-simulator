// CPU cost of the simulation (world.update) during a looped dig / swing / dump cycle on each map.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  for (const map of ['countryside', 'city', 'quarry', 'desert', 'winter', 'forest', 'coast', 'mars']) {
    if (map !== 'countryside') {
      await page.evaluate(async (m) => { await __game.loadWorld({ map: m }); __game.state = 'play'; __game.input.gameActive = true; }, map).catch((e) => console.log('load fail', e.message));
      await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
    }
    const r = await page.evaluate(() => {
      const g = __game, w = g.world;
      g.world.machine.s.engineOn = true; g.world.machine.s.rpm = 1400;
      const times = [];
      const cycle = [
        [1.2, { boom: -0.7 }], [2.5, { arm: -0.8, bucket: -0.9, boom: -0.25 }], [1.5, { bucket: -1 }], [1.5, { boom: 0.9 }], [2.2, { swing: 0.9 }],
        [1.5, { arm: 0.8, bucket: 0.9 }], [1.5, { bucket: 0.9 }], [2.2, { swing: -0.9 }], [1.3, { boom: -0.9 }],
      ];
      const base = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null };
      for (let rep = 0; rep < 3; rep++) for (const [sec, ctl] of cycle) {
        const n = Math.round(sec * 60);
        for (let i = 0; i < n; i++) { const t0 = performance.now(); w.update(1 / 60, Object.assign({}, base, ctl), g.camera.position); times.push(performance.now() - t0); }
      }
      times.sort((a, b) => a - b);
      const sum = times.reduce((a, b) => a + b, 0);
      return { n: times.length, avg: +(sum / times.length).toFixed(2), p50: +times[times.length >> 1].toFixed(2), p95: +times[Math.floor(times.length * 0.95)].toFixed(2), p99: +times[Math.floor(times.length * 0.99)].toFixed(2), max: +times[times.length - 1].toFixed(2), dug: +w.stats.dug.toFixed(2), bodies: w.physics ? w.physics.bodies.length : -1, parts: w.debris ? (w.debris.count || -1) : -1 };
    });
    console.log(map.padEnd(12), JSON.stringify(r));
  }
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
