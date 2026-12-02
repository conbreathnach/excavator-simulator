const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ logs: true });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 120000 });
  console.log('menu reached, build ms', await page.evaluate(() => Math.round(__game.buildMs)));
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'tests/out/e1_menu.png' });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 120000 });
  await page.evaluate(() => __game.step(3, {}));
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'tests/out/e1_play.png' });
  console.log('state', await page.evaluate(() => ({ s: __game.state, eng: __game.world.machine.s.engineOn, rpm: Math.round(__game.world.machine.s.rpm), fps: Math.round(__game.fps) })));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
