const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  for (const sae of [false, true]) for (const dev of ['keyboard', 'gamepad', 'touch']) for (let i = 1; i <= 5; i++) {
    await page.evaluate(([sae, dev, i]) => { __game.settings.set('controls.pattern', sae ? 'sae' : 'iso'); __game.input.lastDevice = dev; __game.ui.tipIndex = i; __game.ui._hud.tip.dataset.key = ''; }, [sae, dev, i]);
    await page.waitForTimeout(250);
    console.log((sae ? 'SAE' : 'ISO') + ' ' + dev.padEnd(8), i, await page.evaluate(() => document.querySelector('#hud-tip').textContent));
  }
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
