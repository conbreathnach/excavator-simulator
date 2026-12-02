// Visual QA of the digging process from different cameras.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ viewport: { width: 1280, height: 720 } });
  const { page } = t;
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  await G(() => { const s = __game.world.machine.s; s.engineOn = true; s.rpm = 1400; __game.engineTimer = 0; });
  await G(() => { window.__run = (sec, c) => __game.step(sec, Object.assign({ boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null }, c)); });
  const shot = async (n) => { await page.waitForTimeout(900); await page.screenshot({ path: `tests/out/dig_${n}.png` }); console.log('shot', n); };
  // a few cycles to make a pit
  await G(() => { for (let k = 0; k < 2; k++) { __run(1.2, { boom: -0.7 }); __run(2.5, { arm: -0.8, bucket: -0.9, boom: -0.25 }); __run(1.5, { bucket: -1 }); __run(1.5, { boom: 0.9 }); __run(2.2, { swing: 0.9 }); __run(1.5, { arm: 0.8, bucket: 0.9 }); __run(1.5, { bucket: 0.9 }); __run(2.2, { swing: -0.9 }); __run(1.3, { boom: -0.9 }); } });
  // dig 1: tool camera, in the ground
  await G(() => { __game.rig.setMode(4); __run(1.0, { boom: -0.7 }); __run(1.3, { arm: -0.8, bucket: -0.9, boom: -0.25 }); });
  await shot('tool_crowd');
  await G(() => { __game.rig.setMode(1); __run(0.8, { arm: -0.8, bucket: -0.9, boom: -0.25 }); });
  await shot('chase_crowd');
  await G(() => { __run(1.5, { bucket: -1 }); __run(1.5, { boom: 0.9 }); __run(2.0, { swing: 0.9 }); __run(1.2, { arm: 0.8, bucket: 0.9 }); __run(0.35, { bucket: 0.9 }); });
  await shot('chase_dump');
  await G(() => { __game.rig.setMode(3); });
  await shot('overhead');
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
