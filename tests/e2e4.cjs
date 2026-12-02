const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 120000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 120000 });
  const tr = () => page.evaluate(() => { const t = __game.world.trucks; return { state: t.state, s: +t.s.toFixed(1), speed: +t.speed.toFixed(2), x: +t.pos.x.toFixed(2), z: +t.pos.z.toFixed(2), yaw: +t.yaw.toFixed(2), load: +t.load.total.toFixed(2), earned: t.earned, delivered: +t.delivered.toFixed(1), count: t.count }; });
  await page.evaluate(() => { __game.world.machine.s.engineOn = true; __game.engineTimer = 0; });
  console.log('t0', JSON.stringify(await tr()));
  for (let i = 0; i < 6; i++) { await page.evaluate(() => __game.step(5, {})); console.log('after', (i + 1) * 5, 's', JSON.stringify(await tr())); const st = (await tr()).state; if (st === 'loading') break; }
  // pour soil above the bed
  await page.evaluate(() => {
    const w = __game.world, t = w.trucks;
    const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
    // bed centre in world: origin + local(0, ., 1.05)
    const bx = t.pos.x + 1.05 * s, bz = t.pos.z + 1.05 * c;
    window.__bed = [bx, t.pos.y + 4.5, bz];
    for (let i = 0; i < 40; i++) w.debris.spawnSoil(bx + (Math.random() - 0.5) * 1.6, t.pos.y + 4.5 + i * 0.02, bz + (Math.random() - 0.5) * 3, 0, 0, 0, 0.15, 2);
  });
  await page.evaluate(() => __game.step(2.5, {}));
  console.log('after 6 m3', JSON.stringify(await tr()));
  await page.screenshot({ path: 'tests/out/e4_a.png' });
  // fill it up
  await page.evaluate(() => {
    const w = __game.world, t = w.trucks; const [bx, by, bz] = window.__bed;
    for (let i = 0; i < 70; i++) w.debris.spawnSoil(bx + (Math.random() - 0.5) * 1.6, by + i * 0.02, bz + (Math.random() - 0.5) * 3, 0, 0, 0, 0.15, 4);
  });
  await page.evaluate(() => __game.step(3, {}));
  console.log('filled', JSON.stringify(await tr()));
  await page.evaluate(() => __game.step(4, {}));
  console.log('leaving', JSON.stringify(await tr()));
  await page.evaluate(() => { const c = __game.camera; __game.rig.setMode(2); });
  await page.evaluate(() => __game.step(0.1, {}));
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'tests/out/e4_b.png' });
  await page.evaluate(() => __game.step(14, {}));
  console.log('gone', JSON.stringify(await tr()), JSON.stringify(await page.evaluate(() => __game.world.stats)));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
