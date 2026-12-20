import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    // forbidden() renders src/app/forbidden.tsx with HTTP 403 (AC-11, plan step 12).
    authInterrupts: true,
  },
};

export default nextConfig;
