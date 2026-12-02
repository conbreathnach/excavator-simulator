// Serve the repo under /excavator-simulator/ (like GitHub Pages project sites) and make sure the game boots, manifest + SW scope are right.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const PREFIX = '/excavator-simulator/';
(async () => {
  const server = http.createServer((req, res) => {
    let u = decodeURIComponent(req.url.split('?')[0]);
    if (!u.startsWith(PREFIX)) { res.writeHead(404); res.end('outside prefix: ' + u); console.log('404 (outside prefix)', u); return; }
    u = u.slice(PREFIX.length); if (u === '' || u.endsWith('/')) u += 'index.html';
    const p = path.join(root, u);
    fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); res.end(); console.log('404', u); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); res.end(d); } });
  });
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console.error: ' + m.text()); });
  await page.goto(`http://localhost:${port}${PREFIX}`);
  await page.waitForFunction(() => window.__game && window.__game.state === 'menu', null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  const info = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { sw: r ? r.scope : null, manifest: document.querySelector('link[rel=manifest]').href, state: __game.state }; });
  console.log(JSON.stringify(info));
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 120000 });
  console.log('play started under sub-path; errors:', errs.length ? errs.join(' | ') : 'none');
  await browser.close(); server.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
