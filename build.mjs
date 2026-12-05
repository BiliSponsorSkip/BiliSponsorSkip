import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

const watch = process.argv.includes('--watch');
mkdirSync('dist', { recursive: true });

const options = {
  entryPoints: ['src/content/main.ts'],
  bundle: true,
  outfile: 'dist/content.js',
  format: 'iife',
  platform: 'browser',
  target: ['chrome110'],
  sourcemap: true,
  logLevel: 'info',
};

function copyStatic() {
  copyFileSync('src/content/styles.css', 'dist/content.css');
}

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  copyStatic();
  console.log('[build] watching src/content/main.ts ...');
} else {
  await esbuild.build(options);
  copyStatic();
  console.log('[build] done -> dist/content.js + dist/content.css');
}
