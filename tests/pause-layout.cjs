// Pause menu layout at desktop and phone-landscape sizes (the menu has grown: Refuel, Photo mode ...).
const { open } = require('./lib.cjs');
(async () => {
  for (const [name, opts] of [['desk', { viewport: { width: 1280, height: 720 } }], ['phone', { touch: true, viewport: { width: 844, height: 390 }, dpr: 1, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }]]) {
    const t = await open(Object.assign({ quality: 'low' }, opts));
    const { page } = t;
    await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
    await page.click('#btn-start');
    await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
    await page.evaluate(() => __game.pause());
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => { const el = __game.ui.screens.pause; const bs = [...el.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return Math.round(r.bottom); }); return { scrollH: el.scrollHeight, clientH: el.clientHeight, lastButtonBottom: Math.max(...bs), buttons: bs.length }; });
    console.log(name, JSON.stringify(m));
    await page.screenshot({ path: 'tests/out/pause_' + name + '.png' });
    if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
    await t.close();
  }
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
