// Per-frame JS cost: frame() (sim + visuals + HUD) and render() submission, low vs high preset, during digging.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ viewport: { width: 844, height: 390 }, dpr: 1 });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  for (const q of (process.env.Q || 'low,high').split(',')) {
    const r = await page.evaluate(async (q) => {
      const g = __game;
      g.settings.set('quality', q); g.settings.set('autoRes', false);
      await g.loadWorld({ map: 'countryside', seed: 5 }); g.state = 'play'; g.input.gameActive = true; g.ui.hide(); g.ui.hud.classList.remove('hidden');
      const s = g.world.machine.s; s.engineOn = true; s.rpm = 1400; g.engineTimer = 0;
      const cyc = [[1.2, { boom: -0.7 }], [2.5, { arm: -0.8, bucket: -0.9, boom: -0.25 }], [1.5, { bucket: -1 }], [1.5, { boom: 0.9 }], [2.2, { swing: 0.9 }], [1.5, { arm: 0.8, bucket: 0.9 }], [2.2, { swing: -0.9 }], [1.3, { boom: -0.9 }]];
      const frame = [], render = [];
      let ci = 0, ct = 0;
      const ctl = g.input.controls;
      for (let i = 0; i < 160; i++) {
        // drive the controls through the real input object so frame() sees them
        const [dur, c] = cyc[ci];
        for (const k of ['boom', 'arm', 'bucket', 'swing', 'blade']) ctl[k] = c[k] || 0;
        ct += 1 / 60; if (ct > dur) { ct = 0; ci = (ci + 1) % cyc.length; }
        const t0 = performance.now();
        g.frame(1 / 60);
        const t1 = performance.now();
        g.render();
        const t2 = performance.now();
        frame.push(t1 - t0); render.push(t2 - t1);
        g.input.endFrame && g.input.endFrame();
      }
      const stat = (a) => { const b = a.slice(30).sort((x, y) => x - y); return { avg: +(b.reduce((x, y) => x + y, 0) / b.length).toFixed(2), p95: +b[Math.floor(b.length * 0.95)].toFixed(2), max: +b[b.length - 1].toFixed(1) }; };
      return { frame: stat(frame), render: stat(render), tris: g.renderer.info.render.triangles, calls: g.renderer.info.render.calls, N: g.world.hf.N };
    }, q);
    console.log(q.padEnd(7), JSON.stringify(r));
  }
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.slice(0, 6).join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
