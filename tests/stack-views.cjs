// Pictures of a few stacks seen from the tool camera.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ quality: 'medium', viewport: { width: 1000, height: 600 } });
  const { page } = t;
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await G(() => { __game.settings.set('gameplay.trucks', false); });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  await G(() => { const g = __game, w = g.world, m = w.machine; m.s.engineOn = true; m.s.rpm = 1300; g.engineTimer = 0; w.trucks.enabled = false; g.state = 'play'; g.input.gameActive = true; g.ui.hide(); g.ui.hud.classList.remove('hidden');
    window.__run = (sec, c) => g.step(sec, Object.assign({ boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null }, c)); });
  const combos = [
    ['trt-forks', { adapter: 'trt', tool: 'forks', size: 2 }, { aux1: 0.5, aux2: 0 }],
    ['tilt-bucket', { adapter: 'tilt', tool: 'gp', size: 3 }, { aux1: 1 }],
    ['rotator-grapple', { adapter: 'rotator', tool: 'grapple', size: 2 }, { aux2: 1 }],
    ['trt-breaker', { adapter: 'trt', tool: 'breaker', size: 1 }, { aux1: -1, aux2: 1 }],
    ['xl-bucket', { adapter: 'none', tool: 'gp', size: 4 }, {}],
    ['xs-bucket', { adapter: 'none', tool: 'gp', size: 0 }, {}],
  ];
  for (const [name, lo, ctl] of combos) {
    await G(([lo, ctl]) => {
      const g = __game, m = g.world.machine;
      g.changeLoadout(lo, { resume: false, quiet: true });
      m.s.swing = 0; m.s.boom = 0.1; m.s.arm = -1.0; m.s.bucket = 0.0; m.updateKinematics(); m.syncRoot();
      __run(0.6, ctl); __run(0.2, {});
      g.rig.setMode(4); g.rig.orbitYaw = 0.65; g.rig.dist = 12; g.step(0.3, {});
    }, [lo, ctl]);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `tests/out/stack_${name}.png`, timeout: 120000 });
    console.log('shot', name);
  }
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
