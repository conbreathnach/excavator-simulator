// Fuel burn, refuel, out-of-fuel behaviour and photo mode.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({});
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 180000 });
  const G = (fn, arg) => page.evaluate(fn, arg);
  // fuel burn
  let r = await G(() => { const m = __game.world.machine; m.s.engineOn = true; const f0 = m.s.fuel; __game.step(60, { boom: 0.2, arm: 0.2 }); return { f0, f1: m.s.fuel, load: m.s.load }; });
  console.log('fuel after 60 s of work', JSON.stringify(r), 'burn/h =', ((r.f0 - r.f1) * 60 * 100).toFixed(1) + '% per hour');
  // run dry
  r = await G(() => { const m = __game.world.machine; m.s.fuel = 0.00001; __game.step(2, {}); return { engineOn: m.s.engineOn, fuel: m.s.fuel, flag: m.s.outOfFuel }; });
  console.log('after running dry', JSON.stringify(r));
  await page.waitForTimeout(600);
  console.log('warn text:', await G(() => document.querySelector('#hud-warn').textContent), '| toast:', await G(() => [...document.querySelectorAll('.toast')].map((e) => e.textContent).join(' / ')));
  // try to start with Enter -> refused
  await page.keyboard.press('Enter'); await page.waitForTimeout(500);
  console.log('engine after Enter while empty:', await G(() => __game.world.machine.s.engineOn));
  // refuel from the pause menu
  await G(() => __game.pause()); await page.waitForTimeout(200);
  await G(() => __game.refuel()); await page.waitForTimeout(200);
  console.log('after refuel:', await G(() => ({ fuel: __game.world.machine.s.fuel, state: __game.state })));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => __game.world.machine.s.engineOn, null, { timeout: 30000 }).catch(() => {});
  console.log('engine after Enter with fuel:', await G(() => __game.world.machine.s.engineOn));
  // photo mode
  await page.keyboard.press('F2'); await page.waitForTimeout(400);
  console.log('photo on: hud hidden =', await G(() => document.querySelector('#hud').classList.contains('hidden')), 'exit button visible =', await G(() => !document.querySelector('#photo-bar').classList.contains('hidden')));
  await page.screenshot({ path: 'tests/out/e11_photo.png' });
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  console.log('after Esc in photo mode: state', await G(() => __game.state), 'photo', await G(() => __game.photo), 'hud hidden', await G(() => document.querySelector('#hud').classList.contains('hidden')));
  await page.keyboard.press('F2'); await page.waitForTimeout(200);
  const dl = page.waitForEvent('download', { timeout: 20000 }).catch(() => null);
  await page.keyboard.press('F8');
  const d = await dl;
  if (d) { await d.saveAs('tests/out/e11_download.png'); console.log('download:', d.suggestedFilename()); } else console.log('NO DOWNLOAD');
  await page.click('#photo-bar button:last-child'); await page.waitForTimeout(300);
  console.log('after exit click: photo', await G(() => __game.photo));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n')); else console.log('no errors');
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
