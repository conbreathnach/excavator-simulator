// Screenshots from the cab at several arm poses and after swinging, to judge the look direction.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ quality: 'medium', viewport: { width: 1100, height: 620 } });
  const { page } = t;
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  if (process.env.MACHINE) await G(async (id) => { __game.settings.set('machine.cls', id); await __game.loadWorld({ map: 'countryside', seed: 12345 }); __game.state = 'play'; __game.input.gameActive = true; __game.ui.hide(); }, process.env.MACHINE);
  await G(() => {
    const g = __game, w = g.world, m = w.machine; m.s.engineOn = true; m.s.rpm = 1300; g.engineTimer = 0; w.trucks.enabled = false; g.rig.setMode(0);
    window.__run = (sec, c) => { const ctl = g.input.controls; const n = Math.round(sec * 60); for (let i = 0; i < n; i++) { for (const k of ['boom', 'arm', 'bucket', 'swing', 'blade']) ctl[k] = c[k] || 0; g.frame(1 / 60); } for (const k of ['boom', 'arm', 'bucket', 'swing', 'blade']) ctl[k] = 0; };
  });
  const shot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: `tests/out/cab_${process.env.MACHINE || 'standard'}_${name}.png`, timeout: 120000 }); console.log('shot', name); };
  await G(() => __run(1.0, {}));                                         await shot('rest');
  await G(() => { __run(1.4, { boom: -0.7 }); __run(1.8, { arm: -0.8, bucket: -0.9 }); __run(1.0, {}); });    await shot('digging');
  await G(() => { __run(2.0, { boom: 0.9 }); __run(1.0, {}); });          await shot('raised');
  await G(() => { __run(2.4, { swing: 0.9 }); __run(1.0, {}); });         await shot('swung');
  await G(() => { __run(2.0, { arm: 0.9 }); __run(1.6, { boom: -0.9 }); __run(1.0, {}); });   await shot('far-low');
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
