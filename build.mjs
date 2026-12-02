// Bundles src/main.js (+ three.js) into js/game.js.  `node build.mjs` = minified, `--dev` = readable + sourcemap, `--watch` = rebuild on change.
import * as esbuild from 'esbuild';
const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const watch = process.argv.includes('--watch');
const dev = watch || process.argv.includes('--dev');
const opts = {
  entryPoints: [arg('entry', 'src/main.js')],
  bundle: true,
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  target: ['es2020'],
  format: 'iife',
  outfile: arg('out', 'js/game.js'),
  legalComments: 'none',
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': dev ? '"development"' : '"production"' },
};
if (watch) {
  const ctx = await esbuild.context(opts);
  await ctx.watch();
  console.log('watching…');
} else {
  await esbuild.build(opts);
}
