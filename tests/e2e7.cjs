const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ touch: true, viewport: { width: 844, height: 390 }, dpr: 2, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  console.log('quality preset on phone:', await page.evaluate(() => __game.settings.get('quality')), 'cells', await page.evaluate(() => __game.world.hf.N));
  await page.screenshot({ path: 'tests/out/e7_menu.png' });
  await page.tap('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'tests/out/e7_play.png' });
  // simulate touching the right stick
  const box = await page.evaluate(() => { const r = document.querySelector('.stick.r').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  console.log('right stick centre', JSON.stringify(box));
  // dispatch pointer events manually
  await page.evaluate((b) => {
    const el = document.querySelector('.stick.r');
    const ev = (type, x, y) => el.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: x, clientY: y, bubbles: true, pointerType: 'touch', isPrimary: true }));
    ev('pointerdown', b.x, b.y); ev('pointermove', b.x - 60, b.y);
  }, box);
  await page.waitForTimeout(200);
  console.log('controls with RS pushed left', await page.evaluate(() => JSON.stringify({ bucket: __game.input.controls.bucket, boom: __game.input.controls.boom, dev: __game.input.lastDevice })));
  await page.evaluate(() => { document.querySelector('.stick.r').dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, bubbles: true })); });
  // toggle drive mode
  await page.tap('.tb.mode');
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'tests/out/e7_drive.png' });
  // switch to the tiltrotator to show aux buttons + activate
  await page.tap('.tb.mode');
  await page.evaluate(() => __game.changeAttachment('trt'));
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'tests/out/e7_trt.png' });
  await page.evaluate(() => __game.changeAttachment('breaker'));
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'tests/out/e7_breaker.png' });
  // attachment menu via touch
  await page.tap('.ttop .tb:nth-child(3)');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'tests/out/e7_attach.png' });
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
