// Fuzz / soak test: random control sequences with every attachment on every map. Reports exceptions, NaNs and runaway values.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const maps = (process.env.MAPS || 'countryside,city,quarry,desert,winter,forest,coast,mars').split(',');
  const problems = [];
  for (const map of maps) {
    await page.evaluate(async ([m, cls]) => { if (cls) __game.settings.set('machine.cls', cls); await __game.loadWorld({ map: m, seed: 777 }); __game.state = 'play'; __game.input.gameActive = true; __game.ui.hide(); }, [map, process.env.CLS || '']);
    const res = await page.evaluate(async () => {
      const g = __game, w = g.world, m = w.machine, out = { errors: [], nan: [], extremes: [], steps: 0 };
      m.s.engineOn = true; m.s.rpm = 1400;
      // deterministic PRNG
      let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const axis = () => { const r = rnd(); return r < 0.45 ? 0 : (rnd() * 2 - 1); };
      const base = { boom: 0, arm: 0, bucket: 0, swing: 0, trackL: 0, trackR: 0, blade: 0, aux1: 0, aux2: 0, activate: 0, horn: 0, raw: null };
      const ids = ['gp', 'gpthumb', 'trench', 'ditch', 'rock', 'sieve', 'trt', 'breaker', 'grapple', 'auger', 'ripper', 'compactor', 'forks', 'magnet'];
      const chk = (tag) => {
        const s = m.s;
        for (const k of ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'swing', 'boom', 'arm', 'bucket', 'blade', 'rpm', 'load', 'speed']) if (!Number.isFinite(s[k])) out.nan.push(tag + ' machine.' + k + '=' + s[k]);
        if (Math.abs(s.x) > 400 || Math.abs(s.z) > 400 || Math.abs(s.y) > 200) out.extremes.push(tag + ' machine pos ' + [s.x, s.y, s.z].map((v) => v.toFixed(1)).join(','));
        for (const b of w.physics.bodies) { if (!b.p.every(Number.isFinite)) { out.nan.push(tag + ' body ' + (b.kind || '?') + ' pos NaN'); break; } if (Math.abs(b.p[1]) > 500 || Math.abs(b.p[0]) > 500 || Math.abs(b.p[2]) > 500) { out.extremes.push(tag + ' body far ' + b.p.map((v) => v.toFixed(0)).join(',')); break; } }
      };
      for (const id of ids) {
        try { g.changeAttachment(id); } catch (e) { out.errors.push('changeAttachment ' + id + ': ' + e.message); continue; }
        for (let seg = 0; seg < 28; seg++) {
          const ctl = Object.assign({}, base, { boom: axis(), arm: axis(), bucket: axis(), swing: axis(), blade: Math.round(axis()), aux1: Math.round(axis()), aux2: Math.round(axis()), activate: rnd() < 0.5 ? 1 : 0, trackL: rnd() < 0.2 ? axis() : 0, trackR: rnd() < 0.2 ? axis() : 0 });
          // sometimes drop things in front of the tool to grab
          if (rnd() < 0.05) { try { const v = new g.camera.position.constructor(); m.attachment.tipWorld(v); w.props.prop(['barrel', 'crate', 'pipeS', 'pipeC', 'log', 'cone', 'block', 'bale', 'tire'][(rnd() * 9) | 0], v.x, v.z, { drop: 0.8 }); } catch (e) { out.errors.push('prop spawn: ' + e.message); } }
          try { g.step(0.25, ctl); out.steps += 15; } catch (e) { out.errors.push(id + ' seg' + seg + ': ' + e.message + ' @ ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')); break; }
          chk(id + '#' + seg);
        }
        if (out.errors.length > 5) break;
      }
      // terrain sanity
      const hf = w.hf; let bad = 0, hmin = 1e9, hmax = -1e9;
      for (let i = 0; i < hf.h.length; i++) { const v = hf.h[i]; if (!Number.isFinite(v)) bad++; else { if (v < hmin) hmin = v; if (v > hmax) hmax = v; } }
      out.terrain = { bad, hmin: +hmin.toFixed(2), hmax: +hmax.toFixed(2), dug: +w.stats.dug.toFixed(1), bodies: w.physics.bodies.length };
      return out;
    });
    const summary = `${map.padEnd(12)} steps=${res.steps} terrain=${JSON.stringify(res.terrain)} errors=${res.errors.length} nan=${res.nan.length} extremes=${res.extremes.length}`;
    console.log(summary);
    for (const e of res.errors.slice(0, 5)) console.log('   ERR', e);
    for (const e of res.nan.slice(0, 5)) console.log('   NAN', e);
    for (const e of res.extremes.slice(0, 5)) console.log('   EXT', e);
    if (res.errors.length || res.nan.length || res.terrain.bad) problems.push(map);
  }
  if (t.errs.length) console.log('PAGE ERRORS:\n' + t.errs.slice(0, 10).join('\n'));
  console.log(problems.length ? 'PROBLEMS in: ' + problems.join(', ') : 'fuzz clean');
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
