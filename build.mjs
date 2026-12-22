// Build-Skript: bündelt die App mit esbuild nach dist/ (für GitHub Pages und den lokalen Helfer).
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const buildTime = new Date().toISOString();

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
cpSync('public', 'dist', { recursive: true });
// PDF-Leser (pdf.js) als eigener Worker für das Einlesen der Grundpositionen
cpSync('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'dist/pdf.worker.min.mjs');
writeFileSync('dist/index.html', readFileSync('index.html', 'utf8').replaceAll('%VERSION%', pkg.version));
// Melde-Seite für Gemeindeverantwortliche (öffentlich, ohne Anmeldung)
writeFileSync('dist/melden.html', readFileSync('melden.html', 'utf8').replaceAll('%VERSION%', pkg.version));

const options = {
  entryPoints: { app: 'src/main.tsx', melden: 'src/melden/main.tsx' },
  external: ['fonts/*'],
  bundle: true,
  splitting: true,
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  format: 'esm',
  target: ['es2022', 'chrome110', 'firefox115', 'safari16'],
  outdir: 'dist',
  chunkNames: 'chunks/[name]-[hash]',
  jsx: 'automatic',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TIME__: JSON.stringify(buildTime),
    'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production'),
  },
  logLevel: 'info',
};

/** Service Worker mit Versionskennung und vollständiger Dateiliste für den Offline-Betrieb. */
function writeServiceWorker() {
  let chunks = [];
  try {
    chunks = readdirSync('dist/chunks').map((f) => `./chunks/${f}`);
  } catch {
    /* keine Teildateien */
  }
  const sw = readFileSync('public/sw.js', 'utf8')
    .replaceAll('%VERSION%', `${pkg.version}-${buildTime}`)
    .replace("'./manifest.webmanifest'];", `'./manifest.webmanifest', './logo.png', './fonts/DMSans.woff', './fonts/DMSans-Italic.woff', './pdf.worker.min.mjs', ${chunks.map((c) => `'${c}'`).join(', ')}];`);
  writeFileSync('dist/sw.js', sw);
}

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
  writeServiceWorker();
}
