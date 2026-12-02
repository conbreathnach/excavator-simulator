const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 120000 });
  const r = await page.evaluate(() => {
    const w = __game.world, m = w.machine, d = w.dig;
    const out = { load0: d.load.total, dug0: d.stats.dug, relax: w.hf.relaxPending, tip: null };
    // step the sim a few frames with zero control and watch the load
    const v = new (m.root.position.constructor)();
    m.attachment.tipWorld(v);
    out.tip = [v.x, v.y, v.z].map((x) => +x.toFixed(2));
    out.ground = w.hf.heightAt(v.x, v.z);
    out.machine = { x: m.s.x, y: m.s.y, z: m.s.z, boom: m.s.boom, arm: m.s.arm, bucket: m.s.bucket };
    out.mouth = null;
    return out;
  });
  console.log(JSON.stringify(r));
  const r2 = await page.evaluate(() => { __game.step(0.5, {}); const d = __game.world.dig; return { load: d.load.total, dug: d.stats.dug, out: d.out }; });
  console.log(JSON.stringify(r2));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
