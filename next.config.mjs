import { readFileSync } from 'node:fs';
/** @type {import('next').NextConfig} */
const isElectron = process.env.ELECTRON === '1';
let sha = process.env.GATE31_SHA || '';
try { if (!sha) sha = readFileSync('.gate31-sha', 'utf8').trim(); } catch { /* no stamp file */ }
const nextConfig = {
  reactStrictMode: true,
  // the dev-only "N" badge sits over the bottom-left of the viewport and covered the AUTO MIX row in screenshots;
  // it is Next's dev tools indicator, not part of the app, so it is off in dev. Production builds never show it.
  devIndicators: false,
  env: { GATE31_SHA: sha, GATE31_BUILT_AT: new Date().toISOString() },
  // Desktop (Electron) build: fully static, served over a private app:// scheme.
  ...(isElectron ? { output: 'export', images: { unoptimized: true } } : {}),
};
export default nextConfig;
