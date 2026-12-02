// README screenshots -> docs/*.jpg (1280x720, JPEG)
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ viewport: { width: 1280, height: 720 } });
  const { page } = t;
  const shot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: `docs/${name}.jpg`, type: 'jpeg', quality: 80 }); console.log('shot', name); };
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await shot('menu');
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const load = async (map, extra = {}) => {
    await page.evaluate(async ([m, e]) => { await __game.loadWorld(Object.assign({ map: m }, e)); __game.state = 'play'; __game.input.gameActive = true; __game.ui.hide(); __game.ui.hud.classList.remove('hidden'); const s = __game.world.machine.s; s.engineOn = true; s.rpm = 1400; }, [map, extra]);
  };
  const cycle = `(function(){ const base = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null };
    const run = (sec, c) => __game.step(sec, Object.assign({}, base, c));
    window.__cyc = { run, dig() { run(1.2, { boom: -0.7 }); run(2.5, { arm: -0.8, bucket: -0.9, boom: -0.25 }); run(1.5, { bucket: -1 }); run(1.5, { boom: 0.9 }); run(2.2, { swing: 0.9 }); }, dump() { run(1.5, { arm: 0.8, bucket: 0.9 }); run(0.4, { bucket: 0.9 }); }, back() { run(2.2, { swing: -0.9 }); run(1.3, { boom: -0.9 }); } }; })()`;
  // --- countryside: cab view, work in progress, orbit shot
  await load('countryside'); await G(cycle);
  await G(() => { __game.rig.setMode(0); __game.step(1.5, {}); });
  await shot('countryside-cab');
  await G(() => { for (let i = 0; i < 3; i++) { __cyc.dig(); __cyc.dump(); __cyc.back(); } __cyc.dig(); __game.rig.setMode(2); __game.step(0.2, {}); });
  await G(() => { __game.step(0.1, { arm: 0.8, bucket: 0.9 }); });
  await shot('digging-orbit');
  // --- night with lights on
  await G(() => { const w = __game.world; w.sky.setTime(21.8); w.sky.setWeather('clear', true); w.machine.s.lights = 2; __game.step(0.5, {}); __game.rig.setMode(2); });
  await shot('night');
  await G(() => { const w = __game.world; w.sky.setTime(15); w.sky.setWeather('storm', true); w.machine.s.lights = 1; __game.step(2, {}); });
  await shot('storm');
  // --- city
  await load('city'); await G(() => { __game.rig.setMode(2); __game.world.sky.setTime(10); __game.step(1, {}); });
  await shot('city');
  // --- quarry with breaker
  await load('quarry'); await G(() => { __game.changeAttachment('breaker'); __game.rig.setMode(2); __game.world.sky.setTime(11); __game.step(1, {}); });
  await shot('quarry-breaker');
  await G(() => { __game.changeAttachment('gp'); __game.state = 'play'; __game.input.gameActive = true; __game.ui.hide(); });
  await load('desert'); await G(() => { __game.rig.setMode(2); __game.world.sky.setTime(16); __game.step(1, {}); }); await shot('desert');
  await load('winter'); await G(() => { __game.rig.setMode(2); __game.step(1, {}); }); await shot('winter');
  await load('forest'); await G(() => { __game.rig.setMode(2); __game.step(1, {}); }); await shot('forest');
  await load('coast'); await G(() => { __game.rig.setMode(2); __game.step(1, {}); }); await shot('coast');
  await load('mars'); await G(() => { __game.rig.setMode(2); __game.step(1, {}); }); await shot('mars');
  // --- pallet forks carrying bricks
  await G(() => { __game.settings.set('gameplay.trucks', false); });
  await load('countryside', { seed: 12345 });
  await G(() => {
    const w = __game.world, m = w.machine, V = m.root.position.constructor; w.trucks.enabled = false;
    __game.changeAttachment('forks'); __game.state = 'play'; __game.input.gameActive = true; __game.ui.hide();
    const att = m.attachment;
    const run = (s, c) => __game.step(s, Object.assign({ boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null }, c));
    const tines = () => { const a = att.group.localToWorld(new V(0.45, -0.9, -0.1)), b = att.group.localToWorld(new V(0.45, -0.9, -1.7)); return { a, b, pitch: Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) }; };
    const target = w.physics.bodies.find((b) => b.kind === 'palletBricks' && Math.abs(b.p[2] - 20.4) < 1);
    m.placeAt(target.p[0], target.p[2] + 8.5, 0, w.hf); m.s.swing = 0; m.s.boom = 0.38; m.s.arm = -1.6; m.s.bucket = -0.8; m.updateKinematics(); m.syncRoot(); run(0.3, {});
    run(1.0, { arm: 0.8 });
    for (let i = 0; i < 100; i++) { const p = tines().pitch; if (Math.abs(p) < 0.01) break; run(0.05, { bucket: -Math.sign(p) * Math.min(1, Math.abs(p) * 5 + 0.05) }); }
    for (let i = 0; i < 300; i++) { const before = m.s.boom; run(0.05, { boom: -0.5, bucket: Math.max(-1, Math.min(1, -tines().pitch * 6)) }); if (Math.abs(m.s.boom - before) < 1e-5 && i > 5) break; }
    for (let i = 0; i < 60; i++) { run(0.1, { trackL: 0.35, trackR: 0.35 }); if (tines().b.z < target.p[2] - 0.5) break; }
    run(0.5, {}); run(1.6, { boom: 0.6 }); run(1.0, {});
    __game.rig.setMode(2); __game.world.sky.setTime(14); __game.ui.hud.classList.remove('hidden'); run(0.3, {});
  });
  await shot('forks-pallet');
  // --- attachment menu + settings screens
  await G(() => { __game.openAttach(); }); await page.waitForTimeout(500); await shot('attachments');
  await G(() => { __game.ui.hide(); __game.state = 'play'; __game.input.gameActive = true; });
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
