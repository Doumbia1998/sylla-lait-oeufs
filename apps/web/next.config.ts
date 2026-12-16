import type { NextConfig } from 'next';

const api = process.env.API_INTERNE_URL ?? 'http://localhost:3001';

const config: NextConfig = {
  // Image Docker légère : seul le nécessaire est copié.
  output: 'standalone',
  poweredByHeader: false,
  // En développement, /api/* va vers l'API. En production, c'est Caddy qui s'en charge.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};

export default config;
