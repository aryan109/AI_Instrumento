const ANALYZER = process.env.ANALYZER_URL ?? 'http://127.0.0.1:8000';
/** desktop / mobile shells (Tauri, plan X1/X2): a static export, no Node server; the analyzer is called directly */
const STATIC = process.env.KEYSUTRA_STATIC === '1';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: [
    '@keysutra/engine',
    '@keysutra/timeline-schema',
    '@keysutra/audio',
    '@keysutra/music-core',
    '@keysutra/learning-engine',
    '@keysutra/storage',
    '@keysutra/ui',
    '@keysutra/sync',
  ],
  ...(STATIC
    ? {
        output: 'export',
        // its own build folder, so a static build never clobbers the dev server's .next
        distDir: process.env.NEXT_DIST_DIR ?? '.next',
        images: { unoptimized: true },
      }
    : {
        // the hub (npm run hub) builds into its own folder, so it never clobbers the dev server's .next
        distDir: process.env.NEXT_DIST_DIR ?? '.next',
        // the dev server opened from phones and tablets on the same Wi-Fi (http://<this computer's address>:3000)
        allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '172.*.*.*', '*.local'],
        async rewrites() {
          return [{ source: '/api/analyzer/:path*', destination: `${ANALYZER}/:path*` }];
        },
      }),
};

export default nextConfig;
