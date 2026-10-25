const ANALYZER = process.env.ANALYZER_URL ?? 'http://127.0.0.1:8000';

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
  async rewrites() {
    return [{ source: '/api/analyzer/:path*', destination: `${ANALYZER}/:path*` }];
  },
};

export default nextConfig;
