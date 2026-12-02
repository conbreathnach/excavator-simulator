// World build time per map and quality preset.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  console.log('initial build', await page.evaluate(() => Math.round(__game.buildMs)), 'ms, quality', await page.evaluate(() => __game.settings.get('quality')));
  for (const q of ['low', 'high']) {
    for (const map of ['countryside', 'city', 'forest', 'mars']) {
      const ms = await page.evaluate(async ([q, map]) => { __game.settings.set('quality', q); const t0 = performance.now(); await __game.loadWorld({ map, seed: 99 }); return Math.round(performance.now() - t0); }, [q, map]);
      const info = await page.evaluate(() => ({ N: __game.world.hf.N, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1, tris: __game.renderer.info.render.triangles, calls: __game.renderer.info.render.calls }));
      console.log(q.padEnd(5), map.padEnd(12), ms + ' ms', JSON.stringify(info));
    }
  }
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
