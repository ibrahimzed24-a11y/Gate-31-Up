/** @type {import('next').NextConfig} */
const isElectron = process.env.ELECTRON === '1';
const nextConfig = {
  reactStrictMode: true,
  // Desktop (Electron) build: fully static, served over a private app:// scheme.
  ...(isElectron ? { output: 'export', images: { unoptimized: true } } : {}),
};
export default nextConfig;
