// Driving / collision test: drive straight in four directions on several maps and report where the machine ends up.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const maps = (process.env.MAPS || 'city,forest,coast,winter').split(',');
  for (const map of maps) {
    await page.evaluate(async (m) => { await __game.loadWorld({ map: m, seed: 4242 }); __game.state = 'play'; __game.input.gameActive = true; __game.ui.hide(); }, map);
    for (let k = 0; k < 4; k++) {
      const r = await page.evaluate((k) => {
        const g = __game, w = g.world, m = w.machine, s = m.s;
        g.resetMachine && g.resetMachine();
        s.engineOn = true; s.rpm = 1400; s.yaw = k * Math.PI / 2; s.swing = 0; s.x = 0; s.z = 0;
        const path = []; let maxBlocked = 0, minY = 1e9, maxTilt = 0;
        for (let i = 0; i < 90; i++) {
          g.step(1, { trackL: 1, trackR: 1 });
          maxBlocked = Math.max(maxBlocked, s.blocked); minY = Math.min(minY, s.y); maxTilt = Math.max(maxTilt, Math.abs(s.pitch), Math.abs(s.roll));
          if (i % 15 === 14) path.push([+s.x.toFixed(0), +s.z.toFixed(0)]);
        }
        return { dir: k, end: [+s.x.toFixed(1), +s.z.toFixed(1)], path: JSON.stringify(path), blocked: +maxBlocked.toFixed(2), minY: +minY.toFixed(1), tiltDeg: +(maxTilt * 57.3).toFixed(0), finite: Number.isFinite(s.x + s.z + s.y) };
      }, k);
      console.log(map.padEnd(8), JSON.stringify(r));
    }
  }
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n')); else console.log('no errors');
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
