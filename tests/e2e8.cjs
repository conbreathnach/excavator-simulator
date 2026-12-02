// Audio exercise: run every one-shot and the continuous update under different weather / maps and report exceptions.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const info = await page.evaluate(() => ({ ok: __game.audio.ok, ready: __game.audio.ready, state: __game.audio.ctx && __game.audio.ctx.state, sr: __game.audio.ctx && __game.audio.ctx.sampleRate }));
  console.log('audio', JSON.stringify(info));
  const r = await page.evaluate(async () => {
    const a = __game.audio, out = [];
    const tryit = (name, fn) => { try { fn(); } catch (e) { out.push(name + ': ' + e.message); } };
    for (const k of ['click', 'toggle', 'error', 'open', 'close', 'money', 'coupler', 'light']) tryit('ui.' + k, () => a.ui(k));
    tryit('clang', () => a.clang(1, 3, 4)); tryit('clang0', () => a.clang(0.3));
    tryit('hammer', () => a.hammerHit(1, 3, 4)); tryit('hammer0', () => a.hammerHit(0.3));
    for (const k of ['barrel', 'crate', 'log', 'bale', 'pipeS', 'pipeL', 'cone', 'rock', undefined]) tryit('body.' + k, () => { a.lastHit = 0; a.bodyHit(k, 6, 5, 5); });
    tryit('rockBreak', () => a.rockBreak(0.8, 1, 1)); tryit('truckHorn', () => a.truckHorn(0.7)); tryit('thunder', () => a.thunder());
    tryit('grab', () => a.grab()); tryit('release', () => a.release()); tryit('splash', () => a.splash(2, 2)); tryit('chip', () => { for (let i = 0; i < 6; i++) a.chip(5, 1, 1); });
    tryit('engineStart', () => a.engineStart()); tryit('engineStop', () => a.engineStop());
    // continuous update with all material profiles and weather
    const base = { engineOn: true, rpm: 1500, load: 0.6, demand: 1.2, swingV: 0.5, speedL: 1, speedR: -1, scale: 1, reversing: true, dig: 1, digMat: 'soil', pour: 0.5, compact: 0.5, drill: 0.5, resist: 0.5, relief: true, horn: true, inCab: true, wind: 0.8, rain: 1, night: true, mapId: 'coast', camPos: [0, 2, 0], camRight: [1, 0, 0], truck: { active: true, x: 10, z: 10, speed: 5 }, events: [] };
    for (const mat of ['soil', 'clay', 'sand', 'gravel', 'rock', 'mud', 'snow', 'asphalt', 'concrete', 'weird']) for (const map of ['countryside', 'city', 'coast', 'mars']) tryit('update.' + mat + '.' + map, () => a.update(0.016, Object.assign({}, base, { digMat: mat, mapId: map, night: map === 'coast', events: [{ type: 'hit', power: 1, x: 1, z: 1 }, { type: 'clang', power: 1, x: 1, z: 1 }, { type: 'bodyhit', kind: 'crate', v: 5, x: 2, z: 2 }, { type: 'nonsense' }] })));
    tryit('update.noevents', () => a.update(0.016, { engineOn: false, rpm: 0, load: 0, demand: 0 }));
    return out;
  });
  console.log('one-shot exceptions:', JSON.stringify(r));
  // let the real loop run with each weather and a few maps for a few seconds
  for (const w of ['rain', 'storm', 'snow', 'fog', 'clear']) {
    await page.evaluate((w) => { __game.world.sky.setWeather(w, true); __game.world.sky.setTime(w === 'storm' ? 23 : 12); }, w);
    await page.waitForTimeout(1500);
  }
  await page.keyboard.down('Space'); await page.waitForTimeout(300); await page.keyboard.up('Space');
  await page.keyboard.down('KeyH'); await page.waitForTimeout(500); await page.keyboard.up('KeyH');
  console.log('final ctx state', await page.evaluate(() => __game.audio.ctx.state));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n')); else console.log('no console errors');
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
