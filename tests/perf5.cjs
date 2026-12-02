// Where does physics.step spend its time?
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ viewport: { width: 640, height: 360 }, dpr: 1 });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const r = await page.evaluate(async () => {
    const g = __game, w = g.world, ph = w.physics;
    const s = w.machine.s; s.engineOn = true; s.rpm = 1400;
    const acc = {}, cnt = {};
    const wrap = (obj, name, label) => { const f = obj[name].bind(obj); obj[name] = (...a) => { const t0 = performance.now(); const r = f(...a); acc[label] = (acc[label] || 0) + (performance.now() - t0); cnt[label] = (cnt[label] || 0) + 1; return r; }; };
    wrap(ph, 'step', 'step'); wrap(ph, '_substep', '_substep'); wrap(ph, '_collectBody', '_collectBody'); wrap(ph, '_solve', '_solve'); wrap(ph, '_updateWC', '_updateWC');
    const cyc = [[1.2, { boom: -0.7 }], [2.5, { arm: -0.8, bucket: -0.9, boom: -0.25 }], [1.5, { bucket: -1 }], [1.5, { boom: 0.9 }], [2.2, { swing: 0.9 }], [1.5, { arm: 0.8, bucket: 0.9 }], [2.2, { swing: -0.9 }], [1.3, { boom: -0.9 }]];
    const base = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null };
    const t0 = performance.now(); let awakeSum = 0, frames = 0, nspheres = 0;
    for (const b of ph.bodies) nspheres += b.n;
    for (let rep = 0; rep < 2; rep++) for (const [dur, c] of cyc) { const n = Math.round(dur * 60); for (let i = 0; i < n; i++) { w.update(1 / 60, Object.assign({}, base, c), g.camera.position); awakeSum += ph.stats.awake || 0; frames++; } }
    const total = performance.now() - t0;
    const out = { frames, totalMs: +total.toFixed(0), bodies: ph.bodies.length, spheres: nspheres, avgAwake: +(awakeSum / frames).toFixed(1) };
    for (const k of Object.keys(acc)) out[k] = { perFrameMs: +(acc[k] / frames).toFixed(3), calls: cnt[k] };
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
