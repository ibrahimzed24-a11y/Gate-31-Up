// Builds native/vendor/g31-loops-library.js: one CommonJS file, no imports at runtime, no network.
// usage: node scripts/build-g31-loops.mjs [outfile]   (esbuild is already present through vitest)
import { build } from 'esbuild';
const out = process.argv[2] || 'dist-native/g31-loops-library.js';
const r = await build({ entryPoints: ['src/engine/library/bundle-entry.ts'], bundle: true, format: 'cjs', platform: 'neutral', target: 'chrome120', outfile: out, legalComments: 'none', minify: false, metafile: true, logLevel: 'warning' });
const bytes = Object.values(r.metafile.outputs)[0].bytes;
console.log(`wrote ${out} (${bytes} bytes, ${Object.keys(r.metafile.inputs).length} source files)`);
