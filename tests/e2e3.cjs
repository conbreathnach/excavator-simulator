const { open } = require('./lib.cjs');
const initPad = () => {
  const mk = () => ({ id: 'Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(),
    axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) });
  window.__pad = mk();
  navigator.getGamepads = () => [window.__pad, null, null, null];
  window.__padSet = (axes, btns) => { window.__pad.axes = axes || [0, 0, 0, 0]; const b = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })); for (const k of Object.keys(btns || {})) { b[k] = { pressed: btns[k] > 0.5, touched: true, value: btns[k] }; } window.__pad.buttons = b; };
  setTimeout(() => window.dispatchEvent(new Event('gamepadconnected')), 0);
};
(async () => {
  const t = await open({ init: initPad });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 120000 });
  // menu navigation with the gamepad: dpad down twice then A
  const press = async (axes, btns, ms = 120) => { await page.evaluate(([a, b]) => window.__padSet(a, b), [axes, btns]); await page.waitForTimeout(ms); };
  await press(null, { 13: 1 }); await press(null, {}); await press(null, { 13: 1 }); await press(null, {});
  console.log('focus after 2x down:', await page.evaluate(() => document.querySelector('.nav.focus') && document.querySelector('.nav.focus').textContent.trim()));
  await press(null, { 0: 1 }); await press(null, {}, 400);
  console.log('screen after A:', await page.evaluate(() => __game.ui.current));
  await press(null, { 1: 1 }); await press(null, {}, 300);
  console.log('screen after B:', await page.evaluate(() => __game.ui.current));
  // start the game with A on START (focus is on the 3rd button now; use click instead)
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 120000 });
  const ctl = () => page.evaluate(() => { const c = __game.input.controls; return { boom: +c.boom.toFixed(2), arm: +c.arm.toFixed(2), bucket: +c.bucket.toFixed(2), swing: +c.swing.toFixed(2), trackL: +c.trackL.toFixed(2), trackR: +c.trackR.toFixed(2), blade: c.blade, aux1: c.aux1, aux2: c.aux2, act: c.activate, horn: c.horn, dev: __game.input.lastDevice }; });
  const test = async (name, axes, btns) => { await press(axes, btns, 150); console.log(name.padEnd(28), JSON.stringify(await ctl())); };
  await test('LS forward (ISO arm out)', [0, -1, 0, 0], {});
  await test('LS right (swing right)', [1, 0, 0, 0], {});
  await test('RS forward (boom lower)', [0, 0, 0, -1], {});
  await test('RS left (bucket curl)', [0, 0, -1, 0], {});
  await test('LT only', null, { 6: 1 });
  await test('RT half', null, { 7: 0.5 });
  await test('LB only (reverse left)', null, { 4: 1 });
  await test('RB + RT 0.8 (rev feather)', null, { 5: 1, 7: 0.8 });
  await test('dpad up/right', null, { 12: 1, 15: 1 });
  await test('X (aux2 -) ', null, { 2: 1 });
  await test('B (aux2 +) + A', null, { 1: 1, 0: 1 });
  await test('L3 horn', null, { 10: 1 });
  await page.evaluate(() => __game.settings.set('controls.pattern', 'sae'));
  await test('SAE: LS forward (boom lower)', [0, -1, 0, 0], {});
  await test('SAE: RS forward (arm out)', [0, 0, 0, -1], {});
  await press(null, {}, 200);
  // Y tap cycles camera
  const cam0 = await page.evaluate(() => __game.rig.mode);
  await press(null, { 3: 1 }, 100); await press(null, {}, 150);
  console.log('camera mode', cam0, '->', await page.evaluate(() => __game.rig.mode));
  // Back tap = lights
  const l0 = await page.evaluate(() => __game.world.machine.s.lights);
  await press(null, { 8: 1 }, 100); await press(null, {}, 150);
  console.log('lights', l0, '->', await page.evaluate(() => __game.world.machine.s.lights));
  // Start = pause
  await press(null, { 9: 1 }, 100); await press(null, {}, 200);
  console.log('state after Start:', await page.evaluate(() => __game.state));
  await press(null, { 9: 1 }, 100); await press(null, {}, 300);
  console.log('state after Start again:', await page.evaluate(() => __game.state));
  if (t.errs.length) console.log('ERRORS:\n' + t.errs.join('\n'));
  await t.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
