// Long soak: 20 minutes of game time with random control activity; watch heap growth, per-step cost and object counts.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ viewport: { width: 800, height: 450 } });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const minutes = +(process.env.MIN || 20);
  const rows = await page.evaluate(async (minutes) => {
    const g = __game, w = g.world, m = w.machine, out = [];
    m.s.engineOn = true; m.s.rpm = 1400;
    let seed = 99; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const axis = () => (rnd() < 0.4 ? 0 : rnd() * 2 - 1);
    const base = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null };
    const ids = ['gp', 'gpthumb', 'rock', 'ditch', 'trt', 'breaker', 'ripper', 'sieve'];
    for (let min = 0; min < minutes; min++) {
      if (min % 3 === 0) g.changeAttachment(ids[(min / 3) % ids.length | 0]);
      m.s.fuel = 1;
      const t0 = performance.now();
      for (let seg = 0; seg < 240; seg++) {       // 240 x 0.25 s = 60 s
        const c = Object.assign({}, base, { boom: axis(), arm: axis(), bucket: axis(), swing: axis(), blade: Math.round(axis()), activate: rnd() < 0.4 ? 1 : 0, trackL: rnd() < 0.1 ? axis() : 0, trackR: rnd() < 0.1 ? axis() : 0 });
        g.step(0.25, c);
      }
      const ms = performance.now() - t0;
      // keep the machine on the pad
      if (Math.hypot(m.s.x, m.s.z) > 40) g.resetMachine(true);
      out.push({ min: min + 1, msPerSimSecond: +(ms / 60).toFixed(1), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1, bodies: w.physics.bodies.length, dug: +w.stats.dug.toFixed(0), earned: Math.round(w.stats.earned), debris: w.debris && w.debris.liveCount ? w.debris.liveCount() : -1 });
    }
    return out;
  }, minutes);
  for (const r of rows) console.log(JSON.stringify(r));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.slice(0, 10).join('\n')); else console.log('no errors');
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
