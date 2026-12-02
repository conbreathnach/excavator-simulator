// Showcase screenshots for every map (cab view + orbit view), 1280x720.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ viewport: { width: 1280, height: 720 } });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const maps = (process.env.MAPS || 'countryside,city,quarry,desert,winter,forest,coast,mars').split(',');
  for (const map of maps) {
    if (map !== 'countryside' || process.env.FORCE_LOAD) {
      await page.evaluate(async (m) => { await __game.loadWorld({ map: m }); __game.state = 'play'; __game.input.gameActive = true; __game.ui.hide(); __game.ui.hud.classList.remove('hidden'); }, map);
      await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
    }
    await page.evaluate(() => { const g = __game; g.world.machine.s.engineOn = true; g.world.machine.s.rpm = 1400; g.rig.setMode(0); g.step(2, {}); });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `tests/out/map_${map}_cab.png` });
    await page.evaluate(() => { __game.rig.setMode(2); __game.step(0.5, {}); });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `tests/out/map_${map}_orbit.png` });
    console.log('shot', map);
  }
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
