// The main menu footer shows the current site and the lifetime totals.
const { open } = require('./lib.cjs');
(async () => {
  const t = await open({ url: 'index.html?quality=low' });
  const { page } = t;
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.evaluate(() => { __game.settings.set('stats', { dug: 123.4, earned: 4560, hours: 1 }); __game.ui.show('menu', false); });
  console.log(await page.evaluate(() => document.querySelector('#menufoot').textContent));
  if (t.errs.length) console.log('ERRORS', t.errs);
  await t.close();
})();
