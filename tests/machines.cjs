// Every machine in the roster: builds, runs a dig cycle, drives, reports reach and shoots an orbit-view picture.
const { open } = require('./lib.cjs');
const IDS = (process.env.IDS || 'mini,compact,midi,wheeled,standard,longreach,heavy,mining').split(',');
(async () => {
  const t = await open({ quality: 'medium', viewport: { width: 1100, height: 620 } });
  const { page } = t;
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  for (const id of IDS) {
    const r = await G(async (id) => {
      const g = __game;
      g.settings.set('machine.cls', id);
      await g.loadWorld({ map: 'countryside', seed: 12345 });
      g.state = 'play'; g.input.gameActive = true; g.ui.hide(); g.ui.hud.classList.remove('hidden');
      const w = g.world, m = w.machine, s = m.s;
      s.engineOn = true; s.rpm = 1300; g.engineTimer = 0; w.trucks.enabled = false;
      const run = (sec, c) => g.step(sec, Object.assign({ boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null }, c));
      const out = { id, name: m.cls.name, S: m.S, hasBlade: m.hasBlade, under: m.cls.under };
      // dig cycle
      run(1.4, { boom: -0.7 }); run(2.4, { arm: -0.8, bucket: -0.9, boom: -0.25 }); run(1.4, { bucket: -1 });
      out.load = +w.dig.load.total.toFixed(2); out.capacity = +(m.attachment.dig.capacity * m.S ** 3).toFixed(2);
      run(1.5, { boom: 0.9 }); run(1.5, { swing: 0.9 }); run(1.5, { arm: 0.8, bucket: 0.9 }); run(1.5, { swing: -0.9 }); run(1.2, { boom: -0.9 });
      // drive 6 s
      const x0 = s.x, z0 = s.z; run(6, { trackL: 1, trackR: 1 }); out.drove = +Math.hypot(s.x - x0, s.z - z0).toFixed(1);
      out.finite = [s.x, s.y, s.z, s.boom, s.arm, s.bucket].every(Number.isFinite);
      // tool reach with the arm out, boom low
      run(2.5, { arm: 1 }); run(1.5, { boom: -0.8 });
      const tip = new m.root.position.constructor(); m.attachment.tipWorld(tip);
      out.reachNow = +Math.hypot(tip.x - s.x, tip.z - s.z).toFixed(1);
      g.rig.setMode(2); g.rig.orbitYaw = 0.75; g.rig.orbitPitch = 0.3; g.rig.dist = 10 + 5 * m.S; g.step(0.3, {});
      return out;
    }, id);
    console.log(JSON.stringify(r));
    await page.waitForTimeout(900);
    await page.screenshot({ path: `tests/out/machine_${id}.png`, timeout: 120000 });
  }
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
