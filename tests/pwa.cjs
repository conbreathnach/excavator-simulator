// Verifies the manifest parses, icons load, the service worker registers and the game shell loads offline.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
(async () => {
  const server = http.createServer((req, res) => {
    let u = decodeURIComponent(req.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html';
    const p = path.join(root, u);
    fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); res.end(d); } });
  });
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console.error: ' + m.text()); });
  await page.goto(`http://localhost:${port}/`);
  const mf = await page.evaluate(async () => { const r = await fetch(document.querySelector('link[rel=manifest]').href); const j = await r.json(); const out = []; for (const i of j.icons) { const x = await fetch(new URL(i.src, document.baseURI)); out.push(i.src + ':' + x.status); } return { name: j.name, icons: out }; });
  console.log('manifest', JSON.stringify(mf));
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller || false, null, { timeout: 20000 }).catch(() => {});
  const reg = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? { scope: r.scope, active: !!r.active } : null; });
  console.log('sw registration', JSON.stringify(reg));
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  await page.waitForTimeout(1500);
  const cached = await page.evaluate(async () => { const c = await caches.open('digsite-v1'); return (await c.keys()).map((k) => new URL(k.url).pathname); });
  console.log('cached', JSON.stringify(cached));
  // offline reload
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 180000 });
  console.log('offline reload OK, state:', await page.evaluate(() => __game.state));
  if (errs.length) console.log('ERRORS:\n' + errs.join('\n')); else console.log('no errors');
  await browser.close(); server.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
