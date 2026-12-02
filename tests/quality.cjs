const { open } = require('./lib.cjs');
(async () => {
  // (a) first run without a quality parameter: SwiftShader is a software renderer -> low
  let t = await open({ url: 'index.html' });
  await t.page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  console.log('first run:', JSON.stringify(await t.page.evaluate(() => ({ gpu: __game.gpu, quality: __game.settings.get('quality'), N: __game.world.hf.N }))));
  await t.close();
  // (b) forced preset
  t = await open({ url: 'index.html?quality=medium' });
  await t.page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  console.log('?quality=medium:', JSON.stringify(await t.page.evaluate(() => ({ quality: __game.settings.get('quality'), N: __game.world.hf.N }))));
  await t.close();
  // (c) automatic reduction when the frame rate stays poor at the minimum render scale
  t = await open({ quality: 'high' });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const r = await page.evaluate(() => {
    const g = __game; const out = [];
    g.settings.set('autoRes', true);
    const snap = () => ({ degrade: g.degrade | 0, scale: +g.autoScale.toFixed(2), shadows: g.effectiveQuality().shadows, terrainShadows: g.effectiveQuality().terrainShadows, grass: Math.round(g.effectiveQuality().grassRadius) });
    out.push(snap());
    for (let i = 0; i < 60; i++) { g.fps = 12; g.autoRes(1); if (i % 8 === 7) out.push(snap()); }
    g.settings.set('quality', 'medium'); g.applyQuality(true); out.push({ afterPresetChange: snap() });
    return out;
  });
  for (const row of r) console.log(JSON.stringify(row));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
