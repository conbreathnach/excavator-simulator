// Screenshot every menu screen at desktop and phone-landscape sizes to check layout.
const { open } = require('./lib.cjs');
(async () => {
  for (const [name, opts] of [['desk', { viewport: { width: 1280, height: 720 } }], ['phone', { touch: true, viewport: { width: 844, height: 390 }, dpr: 1, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }]]) {
    const t = await open(opts);
    const { page } = t;
    await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
    for (const id of ['menu', 'maps', 'machine', 'settings', 'controls', 'help']) {
      await page.evaluate((id) => { __game.ui.stack.length = 0; __game.ui.current = null; __game.ui.show(id, false); }, id);
      await page.waitForTimeout(500);
      // scroll metrics: does the page overflow horizontally?
      const m = await page.evaluate((id) => { const el = __game.ui.screens[id]; return { sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight }; }, id);
      console.log(name, id.padEnd(9), JSON.stringify(m), m.sw > m.cw + 2 ? '<-- H-OVERFLOW' : '');
      await page.screenshot({ path: `tests/out/ui_${name}_${id}.png` });
    }
    // settings tabs
    const tabs = await page.evaluate(() => [...document.querySelectorAll('#ui .tab')].map((t) => t.textContent));
    console.log(name, 'settings tabs:', tabs.join(', '));
    if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
    await t.close();
  }
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
