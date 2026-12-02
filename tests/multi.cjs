// Usage: node tests/multi.cjs <html> <outprefix> '<js expr 1>' '<js expr 2>' ...   (each expr evaluated then screenshot)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); res.end(d); } });
});
(async () => {
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const [, , urlPath, prefix, ...exprs] = process.argv;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); else if (m.type() !== 'warning') console.log('log:', m.text()); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await page.goto(`http://localhost:${port}/${urlPath}`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 90000 });
  for (let i = 0; i < exprs.length; i++) {
    const r = await page.evaluate(exprs[i]);
    if (r !== undefined) console.log(i + ':', JSON.stringify(r));
    await page.screenshot({ path: `${prefix}${i}.png` });
  }
  if (errs.length) console.log('ERRORS:\n' + errs.join('\n'));
  await browser.close(); server.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
