// Every coupler x tool x size combination builds, attaches, moves under random controls and stays finite.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ quality: 'low' });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const machines = (process.env.MACHINES || 'standard,compact,mining').split(',');
  for (const cls of machines) {
    const res = await page.evaluate(async (cls) => {
      const g = __game;
      g.settings.set('machine.cls', cls);
      await g.loadWorld({ map: 'countryside', seed: 777 });
      g.state = 'play'; g.input.gameActive = true; g.ui.hide();
      const w = g.world, m = w.machine, s = m.s;
      s.engineOn = true; s.rpm = 1300; g.engineTimer = 0; w.trucks.enabled = false;
      const base = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null };
      let seed = 4242; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const axis = () => (rnd() < 0.4 ? 0 : rnd() * 2 - 1);
      const tools = ['gp', 'gpthumb', 'trench', 'ditch', 'rock', 'sieve', 'breaker', 'grapple', 'auger', 'ripper', 'compactor', 'forks', 'magnet'];
      const adapters = ['none', 'tilt', 'rotator', 'trt'];
      const out = { combos: 0, errors: [], nan: [], names: new Set() };
      for (const ad of adapters) for (const tool of tools) for (const size of [0, 2, 4]) {
        try {
          g.changeLoadout({ adapter: ad, tool, size }, { resume: false, quiet: true });
          out.combos++;
          out.names.add(m.attachment.name);
          for (let seg = 0; seg < 14; seg++) {
            const c = Object.assign({}, base, { boom: axis(), arm: axis(), bucket: axis(), swing: axis(), aux1: Math.round(axis()), aux2: Math.round(axis()), activate: rnd() < 0.5 ? 1 : 0 });
            g.step(0.25, c);
            for (const k of ['x', 'y', 'z', 'boom', 'arm', 'bucket', 'swing']) if (!Number.isFinite(s[k])) out.nan.push(ad + '/' + tool + '/' + size + ' ' + k);
            const ac = m.attachment.adapter;
            if (ac && !(Number.isFinite(ac.tiltA) && Number.isFinite(ac.rotA))) out.nan.push(ad + '/' + tool + ' adapter angle');
          }
          if (Math.hypot(s.x, s.z) > 30) g.resetMachine(true);
        } catch (e) { out.errors.push(ad + '/' + tool + '/' + size + ': ' + e.message + ' @ ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')); }
      }
      out.names = out.names.size;
      return out;
    }, cls);
    console.log(cls.padEnd(10), JSON.stringify({ combos: res.combos, distinctNames: res.names, errors: res.errors.length, nan: res.nan.length }));
    for (const e of res.errors.slice(0, 6)) console.log('   ERR', e);
    for (const e of res.nan.slice(0, 4)) console.log('   NAN', e);
  }
  if (t.errs.length) console.log('PAGE ERRORS:\n' + t.errs.slice(0, 8).join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
