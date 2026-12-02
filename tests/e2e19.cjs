// Sieve bucket vs normal bucket in the same ground: the sieve should keep rocks/clay and drop fines.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await G(() => { __game.settings.set('gameplay.trucks', false); });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const run = async (att, mapNote) => G((att) => {
    const w = __game.world, m = w.machine; m.s.engineOn = true; m.s.rpm = 1200; __game.engineTimer = 0;
    __game.changeAttachment(att); __game.state = 'play'; __game.input.gameActive = true;
    m.placeAt(0, 0, 0, w.hf); m.s.swing = 0; m.s.boom = 0.38; m.s.arm = -1.6; m.s.bucket = -0.8; m.updateKinematics(); m.syncRoot();
    w.dig.clearLoad();
    const run = (s, c) => __game.step(s, Object.assign({ boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null }, c));
    const comp0 = Array.from(w.dig.load.comp).map((v) => +v.toFixed(3));
    // dig the soil heap near the pad (sand / gravel mound) a few times
    { run(1.2, { boom: -0.7 }); run(1.6, { arm: -0.8, bucket: -0.9, boom: -0.25 }); run(0.8, { bucket: -1 }); }
    return { att, load: +w.dig.load.total.toFixed(2), dug: +w.stats.dug.toFixed(2), comp: Array.from(w.dig.load.comp).map((v) => +v.toFixed(2)).join(',') };
  }, att);
  for (const att of ['gp', 'sieve', 'rock']) { const r = await run(att); console.log(JSON.stringify(r)); await G(() => __game.resetMachine(true)); }
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n')); else console.log('no errors');
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
