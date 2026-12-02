const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 120000 });
  const r = await page.evaluate(() => {
    const w = __game.world, m = w.machine, att = m.attachment;
    const THREE_V = m.root.position.constructor;
    const out = [];
    const lowest = () => {
      m.updateKinematics(); m.syncRoot();
      const g = att.group; g.updateWorldMatrix(true, false);
      let lo = 1e9, far = 0, hi = -1e9;
      const v = new THREE_V();
      for (const [u, vv] of att.profile) { v.set(0, vv, -u).applyMatrix4(g.matrixWorld); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); }
      // horizontal reach from the swing axis (house origin)
      const hp = new THREE_V(); m.house.getWorldPosition(hp);
      const tip = new THREE_V(); att.tipWorld(tip);
      far = Math.hypot(tip.x - hp.x, tip.z - hp.z);
      return { lo: lo - m.root.position.y, hi: hi - m.root.position.y, far, tipY: tip.y - m.root.position.y };
    };
    for (const boom of [0.1, 0.25, 0.4, 0.55]) for (const arm of [-1.9, -1.6, -1.35, -1.1]) for (const bucket of [-1.4, -1.1, -0.8, -0.5]) {
      m.s.boom = boom; m.s.arm = arm; m.s.bucket = bucket; m.s.swing = 0;
      const l = lowest();
      out.push({ boom, arm, bucket, ...l });
    }
    return out.filter((o) => o.lo > 0.55 && o.hi < 3.2 && o.far > 4.2 && o.far < 7).sort((a, b) => a.lo - b.lo).slice(0, 8);
  });
  console.log(r.map((o) => `boom ${o.boom} arm ${o.arm} bucket ${o.bucket} -> lowest ${o.lo.toFixed(2)} highest ${o.hi.toFixed(2)} reach ${o.far.toFixed(2)} tip ${o.tipY.toFixed(2)}`).join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
