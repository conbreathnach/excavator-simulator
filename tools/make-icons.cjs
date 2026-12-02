// Renders icons/icon.svg to PNGs (192, 512, maskable 512) with the pre-installed headless Chromium.
// usage: NODE_PATH=$(npm root -g) node tools/make-icons.cjs
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
(async () => {
  const svg = fs.readFileSync(path.join(root, 'icons/icon.svg'), 'utf8');
  const browser = await chromium.launch();
  const render = async (size, file, maskable) => {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    // maskable icons keep the artwork inside the central 80% safe zone on a full-bleed background
    const inner = maskable ? `<div style="position:absolute;inset:10%">${svg.replace('<svg ', '<svg width="100%" height="100%" ')}</div>` : svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
    await page.setContent(`<body style="margin:0;background:${maskable ? '#0e1114' : 'transparent'};position:relative;width:${size}px;height:${size}px">${inner}</body>`);
    await page.screenshot({ path: path.join(root, 'icons', file), omitBackground: !maskable });
    await page.close();
  };
  await render(192, 'icon-192.png', false);
  await render(512, 'icon-512.png', false);
  await render(512, 'icon-maskable-512.png', true);
  await browser.close();
  console.log('icons written');
})();
