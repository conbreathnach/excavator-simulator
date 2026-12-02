const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 120000 });
  const G = (fn, arg) => page.evaluate(fn, arg);
  await page.evaluate(() => { __game.settings.set('map.id', 'city'); __game.settings.set('map.seed', 4242); });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play' && __game.world.def.id === 'city', null, { timeout: 180000 });
  await G(() => { const w = __game.world, m = w.machine; m.s.engineOn = true; m.s.rpm = 900; __game.engineTimer = 0; __game.settings.set('gameplay.trucks', false); w.trucks.enabled = false; });
  // helper installed in page: move the machine, set attachment, lower tool until it touches
  await G(() => {
    window.T = {
      place(x, z, yaw = 0) { const m = __game.world.machine; m.placeAt(x, z, yaw, __game.world.hf); m.s.swing = 0; m.s.boom = 0.38; m.s.arm = -1.6; m.s.bucket = -0.8; m.updateKinematics(); m.syncRoot(); },
      att(id) { __game.changeAttachment(id); __game.state = 'play'; __game.input.gameActive = true; },
      tip() { const v = new (__game.world.machine.root.position.constructor)(); __game.world.machine.attachment.tipWorld(v); return v; },
      lower(maxSec = 8, extra = {}) { for (let i = 0; i < maxSec * 20; i++) { const v = T.tip(); const g = __game.world.hf.heightAt(v.x, v.z); if (v.y < g + 0.04) return { ok: true, t: i / 20, y: v.y - g }; __game.step(0.05, Object.assign({ boom: -0.7 }, extra)); } const v = T.tip(); return { ok: false, y: v.y - __game.world.hf.heightAt(v.x, v.z) }; },
      hf() { return __game.world.hf; },
    };
  });
  // ---- breaker on the old concrete slab at (24,10)
  await G(() => { T.place(24, 21); T.att('breaker'); });
  const low = await G(() => T.lower(10, { arm: 0.25 }));
  console.log('breaker lowered', JSON.stringify(low));
  const slab = await G(() => { const hf = T.hf(), v = T.tip(); const idx = hf.nearestIdx(v.x, v.z); return { x: +v.x.toFixed(2), z: +v.z.toFixed(2), mat: hf.surfaceMatIdx(idx), pt: +hf.pt[idx].toFixed(3), pb: +hf.pb[idx].toFixed(3), h: +hf.h[idx].toFixed(3), pave: hf.hasPavement(idx) }; });
  console.log('slab under tip', JSON.stringify(slab));
  await G(() => __game.step(3.0, { activate: 1 }));
  const after = await G(() => { const hf = T.hf(), v = T.tip(); const idx = hf.nearestIdx(v.x, v.z); return { pt: +hf.pt[idx].toFixed(3), pb: +hf.pb[idx].toFixed(3), h: +hf.h[idx].toFixed(3), mat: hf.surfaceMatIdx(idx), chips: __game.world.debris.n, dug: +__game.world.stats.dug.toFixed(2) }; });
  console.log('after 3s hammering', JSON.stringify(after));
  await G(() => __game.step(6, { activate: 1 }));
  console.log('after 9s', JSON.stringify(await G(() => { const hf = T.hf(), v = T.tip(); const idx = hf.nearestIdx(v.x, v.z); return { pt: +hf.pt[idx].toFixed(3), h: +hf.h[idx].toFixed(3), mat: hf.surfaceMatIdx(idx), pave: hf.hasPavement(idx) }; })));
  await G(() => { __game.rig.setMode(4); __game.step(0.05, {}); });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'tests/out/e5_breaker.png' });
  // ---- bucket vs hard ground: should be blocked
  await G(() => { T.place(24, 21); T.att('gp'); });
  const hb = await G(() => { const r = T.lower(8, { arm: 0.2 }); __game.step(1.0, { boom: -1 }); const o = __game.world.dig.out; return { r, hardPen: +o.hardPen.toFixed(3), blocked: +__game.world.machine.s.blocked.toFixed(2), boom: +__game.world.machine.s.boom.toFixed(3) }; });
  console.log('bucket pressed on concrete', JSON.stringify(hb));
  // ---- winter: ripper on frozen ground
  await G(() => __game.loadWorld({ map: 'winter', seed: 99 }).then(() => __game.enterPlay(true)));
  await G(() => { const w = __game.world, m = w.machine; m.s.engineOn = true; m.s.rpm = 900; __game.engineTimer = 0; w.trucks.enabled = false; });
  await G(() => { window.T = Object.assign(window.T || {}, {}); });
  await G(() => { T.place(0, 4); });
  console.log('winter surface mat at spawn:', await G(() => { const hf = T.hf(); return { mat: hf.surfaceMatAt(0, -6), topMat: hf.topMat, h: +hf.heightAt(0, -6).toFixed(2) }; }));
  // dig the snow with the bucket first
  await G(() => T.att('gp'));
  console.log('bucket lowering on snow', JSON.stringify(await G(() => T.lower(8, { arm: 0.3 }))));
  await G(() => __game.step(2.5, { arm: -0.8, bucket: -0.9, boom: -0.25 }));
  console.log('after dragging bucket', JSON.stringify(await G(() => { const hf = T.hf(), v = T.tip(); const idx = hf.nearestIdx(v.x, v.z); return { mat: hf.surfaceMatIdx(idx), depthBelowOrig: +(hf.h0[idx] - hf.h[idx]).toFixed(2), load: +__game.world.dig.load.total.toFixed(2), hardPen: +__game.world.dig.out.hardPen.toFixed(3) }; })));
  await G(() => { T.att('ripper'); T.place(0, 4); });
  console.log('ripper lowering', JSON.stringify(await G(() => T.lower(8, { arm: 0.3 }))));
  const rip0 = await G(() => { const hf = T.hf(), v = T.tip(); const idx = hf.nearestIdx(v.x, v.z); return { g: +hf.g[idx].toFixed(2), h: +hf.h[idx].toFixed(2), mat: hf.surfaceMatIdx(idx) }; });
  await G(() => __game.step(3.0, { arm: -0.6, boom: -0.35 }));
  const rip1 = await G(() => { const hf = T.hf(), v = T.tip(); const idx = hf.nearestIdx(v.x, v.z); return { g: +hf.g[idx].toFixed(2), h: +hf.h[idx].toFixed(2), mat: hf.surfaceMatIdx(idx), tipY: +v.y.toFixed(2), rip: __game.world.dig.out.rip }; });
  console.log('ripper before/after', JSON.stringify(rip0), JSON.stringify(rip1));
  // ---- countryside: auger + compactor + grapple + magnet
  await G(() => __game.loadWorld({ map: 'countryside', seed: 31 }).then(() => __game.enterPlay(true)));
  await G(() => { const w = __game.world, m = w.machine; m.s.engineOn = true; m.s.rpm = 900; __game.engineTimer = 0; w.trucks.enabled = false; T.place(0, 4); T.att('auger'); });
  console.log('auger lowering', JSON.stringify(await G(() => T.lower(8, { arm: 0.3 }))));
  await G(() => __game.step(4.0, { activate: 1, boom: -0.25 }));
  console.log('auger hole', JSON.stringify(await G(() => { const hf = T.hf(), v = T.tip(); const idx = hf.nearestIdx(v.x, v.z); return { depth: +(hf.h0[idx] - hf.h[idx]).toFixed(2), tipY: +v.y.toFixed(2), drill: __game.world.dig.out.drill }; })));
  await page.screenshot({ path: 'tests/out/e5_auger.png' });
  await G(() => { T.att('compactor'); T.place(-17, 8); });
  console.log('compactor lowering', JSON.stringify(await G(() => T.lower(8, { arm: 0.0 }))));
  const c0 = await G(() => { const hf = T.hf(), v = T.tip(); return { h: +hf.heightAt(v.x, v.z).toFixed(3), tipY: +v.y.toFixed(3) }; });
  await G(() => __game.step(3.0, { activate: 1, boom: -0.2 }));
  const c1 = await G(() => { const hf = T.hf(), v = T.tip(); return { h: +hf.heightAt(v.x, v.z).toFixed(3), tipY: +v.y.toFixed(3), compact: __game.world.dig.out.compact }; });
  console.log('compactor on the soil heap', JSON.stringify(c0), JSON.stringify(c1));
  // grapple a crate
  await G(() => { T.place(24, 4); T.att('grapple'); });
  const crate = await G(() => { const w = __game.world; const v = T.tip(); const b = w.props.prop('crate', v.x, v.z, { drop: 0.5, yaw: 0 }); window.__crate = b; __game.step(1.5, {}); return { x: +b.p[0].toFixed(2), y: +b.p[1].toFixed(2), z: +b.p[2].toFixed(2), asleep: b.asleep }; });
  console.log('crate spawned', JSON.stringify(crate));
  console.log('lowering grapple', JSON.stringify(await G(() => T.lower(8, { arm: 0.2 }))));
  await G(() => { const v = T.tip(); const b = __crate; b.p[0] = v.x; b.p[2] = v.z; b.p[1] = v.y + 0.5; b.wake(); __game.step(1.0, {}); });
  await G(() => __game.step(2.0, { aux1: -1 }));
  console.log('grapple held', JSON.stringify(await G(() => { const g = __game.world.machine.attachment.grabber; return { held: !!g.held, open: +__game.world.machine.attachment.open.toFixed(2) }; })));
  await G(() => __game.step(1.2, { boom: 1 }));
  console.log('lifted crate', JSON.stringify(await G(() => { const b = __crate; return { y: +b.p[1].toFixed(2), grabbed: b.grabbed }; })));
  await G(() => __game.step(1.5, { aux1: 1 }));
  console.log('released', JSON.stringify(await G(() => { const g = __game.world.machine.attachment.grabber; const b = __crate; return { held: !!g.held, y: +b.p[1].toFixed(2), grabbed: b.grabbed }; })));
  // magnet + barrel
  await G(() => { T.place(24, 4); T.att('magnet'); });
  await G(() => { const v = T.tip(); const b = __game.world.props.prop('barrel', v.x + 0.3, v.z, { drop: 0.5 }); window.__barrel = b; __game.step(1.5, {}); });
  console.log('magnet lowering', JSON.stringify(await G(() => T.lower(8, { arm: 0.2 }))));
  await G(() => { const v = T.tip(); const b = __barrel; b.p[0] = v.x; b.p[2] = v.z; b.wake(); __game.step(0.5, {}); __game.step(1.5, { activate: 1 }); });
  console.log('magnet held', JSON.stringify(await G(() => ({ held: !!__game.world.machine.attachment.grabber.held, barrelGrabbed: __barrel.grabbed }))));
    if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
